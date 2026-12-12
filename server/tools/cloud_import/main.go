package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"time"

	jsoniter "github.com/json-iterator/go"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "迁移工具拒绝继续：", err)
		os.Exit(1)
	}
}

func run(arguments []string) error {
	flags := flag.NewFlagSet("cloud_import", flag.ContinueOnError)
	recordsPath := flags.String("records", "", "旧records导出JSON数组/JSONL/集合包装文件")
	usersPath := flags.String("users", "", "旧users导出JSON数组/JSONL/集合包装文件，确实为空时提供[]文件")
	appId := flags.String("app-id", expectedAppId, "必须与原微信小程序AppID相同")
	reportPath := flags.String("report", "", "可选：保存脱敏对账报告，文件必须不存在")
	planPath := flags.String("plan", "", "可选：保存含私密身份和账目的规范化计划，文件必须不存在")
	verifyPath := flags.String("verify", "", "可选：离线核对新库导出的{users:[],records:[]}文件")
	allowDerived := flags.Bool("allow-derived-users", false, "仅确认旧版确无users行时允许按账目推导，报告标记derived_user")
	apply := flags.Bool("apply", false, "显式连接MAJIANG_IMPORT_DSN并导入已建表的新空库；默认不连接数据库")
	confirmDatabase := flags.String("confirm-database", "", "执行导入时必须精确填写目标数据库名")
	expectedHash := flags.String("expected-sha256", "", "执行导入时必须填写已审阅报告的canonical_sha256")
	if err := flags.Parse(arguments); err != nil {
		return err
	}
	if flags.NArg() != 0 || *recordsPath == "" || *usersPath == "" {
		return fmt.Errorf("必须指定--records与--users；默认只离线校验，不创建表、不连接数据库")
	}
	if *apply && *verifyPath != "" {
		return fmt.Errorf("--apply与--verify必须分开执行")
	}
	if !*apply && (*confirmDatabase != "" || *expectedHash != "") {
		return fmt.Errorf("数据库执行确认参数只能与--apply一起使用")
	}
	now := time.Now()
	source, err := ReadCloud(ReadCloudReq{RecordsPath: *recordsPath, UsersPath: *usersPath, AppId: *appId, Now: now, AllowDerivedUsers: *allowDerived})
	if err != nil {
		return err
	}
	report, err := BuildReport(source)
	if err != nil {
		return err
	}
	if *verifyPath != "" {
		target, err := ReadMysqlExport(*verifyPath, now)
		if err != nil {
			return err
		}
		if err := CompareDatasets(source, target); err != nil {
			return err
		}
		fmt.Fprintln(os.Stderr, "离线逐条对账通过：用户hash/条数、全部正负账目及毫秒时间完全一致。")
	}
	if *planPath != "" {
		if err := writePrivateJson(*planPath, source); err != nil {
			return err
		}
	}
	if *reportPath != "" {
		if err := writePrivateJson(*reportPath, report); err != nil {
			return err
		}
	}
	if *apply {
		if *expectedHash == "" || *expectedHash != report.Sha256 {
			return fmt.Errorf("--expected-sha256与本次源数据不符；先重新离线校验并review，不连接数据库")
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
		defer cancel()
		if err := ApplySource(ctx, source, os.Getenv("MAJIANG_IMPORT_DSN"), *confirmDatabase); err != nil {
			return err
		}
		fmt.Fprintln(os.Stderr, "新空库事务导入及回读对账成功；没有修改旧云数据库，没有导入会话。")
	}
	encoded, err := jsoniter.MarshalIndent(report, "", "  ")
	if err != nil {
		return err
	}
	_, err = fmt.Fprintln(os.Stdout, string(encoded))
	return err
}

func writePrivateJson(path string, value any) error {
	encoded, err := jsoniter.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return fmt.Errorf("输出文件无法创建或已存在；不会覆盖已有文件")
	}
	if _, err := file.Write(append(encoded, '\n')); err != nil {
		file.Close()
		return fmt.Errorf("写入输出文件失败")
	}
	if err := file.Sync(); err != nil {
		file.Close()
		return fmt.Errorf("输出文件持久化失败")
	}
	return file.Close()
}
