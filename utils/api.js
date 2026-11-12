function callCloud(name, data = {}) {
  return new Promise((resolve, reject) => {
    // #ifdef MP-WEIXIN
    if (typeof wx === 'undefined' || !wx.cloud) { reject(new Error('云开发未初始化')); return; }
    wx.cloud.callFunction({ name, data,
      success: res => {
        if (res.result?.success === true) resolve(res.result);
        else {
          const error = new Error(res.result?.message || '云函数返回异常');
          error.definiteRejection = res.result?.success === false;
          if (typeof res.result?.code === 'string') error.code = res.result.code;
          reject(error);
        }
      },
      fail: error => reject(error || new Error('云函数调用失败'))
    });
    // #endif
    // #ifndef MP-WEIXIN
    reject(new Error('非微信小程序环境'));
    // #endif
  });
}

function callRecordApi(action, data = {}) {
  return callCloud('recordApi', { action, ...data }).then(result => {
    if (result.action !== action || typeof result.owner !== 'string' || !result.owner) {
      const error = new Error('recordApi云函数版本不匹配，请重新上传部署');
      error.code = 'CLOUD_PROTOCOL_MISMATCH';
      throw error;
    }
    return result;
  });
}

const writes = new Set();
export async function apiAddRecord(date, amount, isWin) {
  if (writes.has(date)) throw new Error('这一天正在保存，请稍候');
  writes.add(date);
  try {
    const result = await callRecordApi('saveRecord', { date, amount, isWin });
    if (!result.data || result.data.date !== date || result.data.amount !== amount || result.data.isWin !== isWin || !Number.isFinite(result.data.updatedAt) || !Number.isSafeInteger(result.recordSnapshotVersion) || !['created', 'updated'].includes(result.data.operation)) throw new Error('保存返回格式异常，需核对保存结果');
    return result;
  } finally { writes.delete(date); }
}

export async function apiGetRecordSnapshot() {
  const result = await callRecordApi('getRecordSnapshot');
  if (!Array.isArray(result.data) || !Number.isSafeInteger(result.recordSnapshotVersion)) throw new Error('完整账目快照返回格式异常');
  return result;
}

export async function apiCheckRecordSnapshotVersion() {
  const result = await callRecordApi('checkRecordSnapshotVersion');
  if (!Number.isSafeInteger(result.recordSnapshotVersion)) throw new Error('快照版本返回格式异常');
  return result;
}

export async function apiGetRecord(date) {
  const result = await callRecordApi('getRecord', { date });
  if (result.data !== null && (!result.data || result.data.date !== date || !Number.isSafeInteger(result.data.amount) || typeof result.data.isWin !== 'boolean')) throw new Error('单日账目返回格式异常');
  return result;
}
