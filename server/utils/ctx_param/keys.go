package ctx_param

type contextKey string

const (
	uidKey         contextKey = "uid"
	logidKey       contextKey = "logid"
	databaseKey    contextKey = "database"
	transactionKey contextKey = "transaction"
)
