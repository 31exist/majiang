package consts

// 业务缓存key集中维护；参数使用token的SHA-256，不使用原始凭证。
const UserSessionCacheKeyFormat = "user_session:%s" // %s：tokenHash。
