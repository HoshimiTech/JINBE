const Sentry = require('@sentry/node');
const { nodeProfilingIntegration } = require('@sentry/profiling-node');
// .envがあれば読み込む(本番環境では環境変数を直接使用するため、無くてもよい)
try {
	process.loadEnvFile();
} catch (err) {
	// .envが存在しない場合のみ無視し、それ以外(権限エラー等)は再スローする
	if (err.code !== 'ENOENT') throw err;
}

Sentry.init({
	dsn: process.env.sentry_dsn,
	// 未設定の場合は、Sentryのデフォルト値(production)が使用される
	environment: process.env.sentry_environment || undefined,
	integrations: [nodeProfilingIntegration()],
	tracesSampleRate: 1.0,
	profilesSampleRate: 1.0,
});
