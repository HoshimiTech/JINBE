const Sentry = require('@sentry/node');
const { nodeProfilingIntegration } = require('@sentry/profiling-node');
// .envがあれば読み込む(本番環境では環境変数を直接使用するため、無くてもよい)
try {
	process.loadEnvFile();
} catch {
	// .envが存在しない場合は無視
}

Sentry.init({
	dsn: process.env.sentry_dsn,
	integrations: [nodeProfilingIntegration()],
	tracesSampleRate: 1.0,
	profilesSampleRate: 1.0,
});
