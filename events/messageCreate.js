const {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	MessageFlags,
} = require('discord.js');
require('dotenv').config({ quiet: true });
const cooldown = new Map();
const Sentry = require('@sentry/node');
const serverDB = require('../models/server_db');
const { extractUrls, checkUrlSafety } = require('../lib/check_url.js');
const { expandMessageLink } = require('../lib/message_expand.js');
// for using sentry
require('../instrument');
const urlLimit = parseInt(process.env.url_limit) || 10;

module.exports = async (client, message) => {
	try {
		if (message.author.bot) return;
		if (!message.guild) return;

		const myPermissions = message.guild.members.me
			.permissionsIn(message.channel)
			.toArray();
		const conditions = [
			'ViewChannel',
			'SendMessages',
			'ManageMessages',
			'EmbedLinks',
			'AttachFiles',
		];
		for (const key in conditions) {
			if (!myPermissions.includes(conditions[key])) {
				return;
			}
		}

		// URLがあるメッセージだけサーバー設定をDBから取得する
		const urls = extractUrls(message.content);

		if (urls.length) {
			const server = await serverDB.findById(message.guild.id);

			// URLチェック(時間がかかるため完了を待たない)
			if (server?.url_check?.status) {
				checkUrlSafety(urls.slice(0, urlLimit), message, server);
			}

			// Discordのメッセージリンクなら展開
			if (server?.message_expand) {
				await expandMessageLink(client, message);
			}
		}

		// プレフィクスが要らない系コマンド
		if (
			message.content.match(/jinbeおはよう/) ||
			message.content.match(/おはようjinbe/)
		) {
			message.channel.send('おはよう！');
		} else if (
			message.content.match(/jinbeこんにちは/) ||
			message.content.match(/こんにちはjinbe/)
		) {
			message.channel.send('こんにちわああああ！');
		} else if (
			message.content.match(/jinbeこんばんは/) ||
			message.content.match(/こんばんはjinbe/)
		) {
			message.channel.send('こんばんわ！！');
		} else if (
			message.content.match(/jinbeおやすみ/) ||
			message.content.match(/おやすみjinbe/)
		) {
			message.channel.send('おやすみ～\nいい夢見てね…');
		} else if (
			/^omikuji$|^jinbe$|^omikujinbe$|^janken$/.test(message.content)
		) {
			// ここのコードは、チャット入力コマンドがスラッシュコマンドに仕様変更になったことによる案内文を表示するコード
			const guildId = message.guild.id;
			const now = Date.now();
			const cooldownAmount = 24 * 60 * 60 * 1000; // 1週間

			if (!cooldown.has(guildId) || now > cooldown.get(guildId)) {
				const deleteButton = new ActionRowBuilder().addComponents(
					new ButtonBuilder()
						.setLabel('このメッセージを削除する')
						.setEmoji('🗑️')
						.setCustomId('delete')
						.setStyle(ButtonStyle.Secondary),
				);
				message.reply({
					content:
						'申し訳ございません。「omikuji」、「jinbe」、「omikujinbe」、「janken」を利用したおみくじやじゃんけんは、スラッシュコマンドに移行しました。\n`/omikuji`や`/janken`、`/jinbe`コマンドをご利用ください。',
					components: [deleteButton],
					flags: MessageFlags.Ephemeral,
				});

				cooldown.set(guildId, now + cooldownAmount);
				setTimeout(() => cooldown.delete(guildId), cooldownAmount);
			}
		}
	} catch (err) {
		Sentry.setTag('Error Point', 'messageCreate');
		Sentry.captureException(err);
	}
};
