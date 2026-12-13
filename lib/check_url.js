// for using sentry
require('../instrument');

const { EmbedBuilder } = require('discord.js');
const Sentry = require('@sentry/node');

// Norton Safe WebのAPIのレート制限を考慮した、リクエスト間の待機時間(ms)
const REQUEST_INTERVAL_MS = 2500;
// 安全確認済みリアクションを削除するまでの時間(ms)
const SAFE_REACTION_DURATION_MS = 5000;

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * メッセージ本文からURLを抽出する関数
 * @param {string} content メッセージ本文
 * @returns {string[]} 末尾の句読点等を除去したURLの配列
 */
function extractUrls(content) {
	// コピペで混入する不可視文字(ゼロ幅文字、U+FFFC、U+FFFD)もURLの区切りとして扱う
	return (
		String(content).match(
			/https?:\/\/[^\s<>"`​-‍⁠￼�]+/g,
		) || []
	)
		.map((url) => url.replace(/[.,!?;:'"\])}、。！？」』）］｝]+$/u, ''))
		.filter(Boolean);
}

/**
 * Norton Safe WebのratingをURLの評価に変換する関数
 * @param {string} rating Norton Safe Webのrating
 * @returns {'danger'|'caution'|'safe'|'unknown'}
 */
function ratingToLevel(rating) {
	switch (rating) {
		case 'b':
			return 'danger';
		case 'w':
			return 'caution';
		case 'r':
		case 'g':
			return 'safe';
		default:
			return 'unknown';
	}
}

const LEVEL_LABELS = {
	danger: '危険な',
	caution: '注意が必要な',
	unknown: '安全性が不明な',
};

/**
 * 1件のURLの安全性をNorton Safe Webに問い合わせる関数
 * @param {string} url
 * @returns {Promise<'danger'|'caution'|'safe'|'unknown'|null>} 取得に失敗した場合はnull
 */
async function fetchUrlLevel(url) {
	const requestURL = `https://safeweb.norton.com/safeweb/sites/v1/details?url=${encodeURIComponent(url)}&insert=0`;
	const res = await fetch(requestURL);

	if (!res.ok) {
		Sentry.setTag('Error Point', 'NortonSafeWebAPI');
		Sentry.captureException(
			new Error(
				`Norton Safe Web API returned status ${res.status} for URL: ${url}`,
			),
		);
		return null;
	}

	try {
		const data = await res.json();
		return ratingToLevel(data.rating);
	} catch (err) {
		Sentry.setTag('Error Point', 'NortonSafeWebAPIParseToJSON');
		Sentry.captureException(err);
		return null;
	}
}

/**
 * 警告メッセージのEmbedを作成する関数
 * @param {'danger'|'caution'|'unknown'} level
 * @param {string} authorId 投稿者のユーザーID
 * @returns {EmbedBuilder}
 */
function buildWarningEmbed(level, authorId) {
	const label = LEVEL_LABELS[level];
	const isCritical = level === 'danger' || level === 'caution';

	return new EmbedBuilder()
		.setTitle(`⚠⚠⚠${label}URLを検知しました！⚠⚠⚠`)
		.setDescription(
			`<@${authorId}> が投稿した内容には、__${label}URLが含まれる可能性が高いです__\n\n__**${
				isCritical
					? '絶対に、アクセスしないでください!'
					: '注意してアクセスしてください!'
			}**__`,
		)
		.setColor(isCritical ? 0xff0000 : 0xffff00)
		.setFooter({
			text: '※アクセスする際は、自己責任でお願いいたします。また、短縮URLの場合、実際のURLと異なる評価がされる可能性がありますので、ご注意ください。※',
		});
}

/**
 * URLの安全性をチェックし、問題があれば警告、全て安全なら✅リアクションを付ける関数
 * @param {string[]} urls チェック対象のURL
 * @param {object} message discord.jsのMessageオブジェクト
 * @param {object} server サーバー設定(serverDBのドキュメント)
 * @returns {Promise<void>}
 */
async function checkUrlSafety(urls, message, server) {
	try {
		// 取得できなかったURLがあっても、安全確認済みとはみなさないために記録する
		let allChecked = true;

		for (const [index, url] of urls.entries()) {
			let level = null;
			try {
				level = await fetchUrlLevel(url);
			} catch (err) {
				// ネットワークエラー等が起きても、残りのURLのチェックは続行する
				Sentry.setTag('Error Point', 'NortonSafeWebAPIRequest');
				Sentry.captureException(err);
			}

			if (level === null) {
				allChecked = false;
			} else if (level !== 'safe') {
				// 安全性が不明な場合は、設定が有効な場合のみ警告する
				if (level !== 'unknown' || server?.url_check?.warnUnknownStatusURL) {
					await message.reply({
						embeds: [buildWarningEmbed(level, message.author.id)],
					});
					return;
				}
			}

			// APIのレート制限を考慮して、リクエスト間に待機時間を設ける(最後のURLの後は不要)
			if (index < urls.length - 1) await sleep(REQUEST_INTERVAL_MS);
		}

		if (!allChecked) return;

		// 全てのURLが安全な場合はリアクションを追加し、一定時間後に削除する
		try {
			const safeReaction = await message.react('✅');
			setTimeout(() => {
				safeReaction.users.remove(message.client.user.id).catch(() => {});
			}, SAFE_REACTION_DURATION_MS);
		} catch {
			// リアクションの追加に失敗しても無視
		}
	} catch (err) {
		Sentry.setTag('Error Point', 'urlCheck');
		Sentry.captureException(err);
	}
}

module.exports = { extractUrls, checkUrlSafety };
