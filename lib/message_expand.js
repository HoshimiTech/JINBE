// for using sentry
require('../instrument');

const {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	EmbedBuilder,
} = require('discord.js');
const Sentry = require('@sentry/node');

const MESSAGE_URL_REGEX =
	/https?:\/\/discord\.com\/channels\/(\d+)\/(\d+)\/(\d+)/;

/**
 * 無効化された注意喚起ボタンを作成する関数
 * @param {string} customId
 * @param {string} label
 * @returns {ButtonBuilder}
 */
function warningButton(customId, label) {
	return new ButtonBuilder()
		.setCustomId(customId)
		.setEmoji('⚠️')
		.setLabel(label)
		.setDisabled(true)
		.setStyle(ButtonStyle.Secondary);
}

/**
 * 展開対象のメッセージから、Embedと注意喚起ボタンを作成する関数
 * @param {object} fetchedMessage 展開元のMessageオブジェクト
 * @returns {{embeds: EmbedBuilder[]|object[], components: ActionRowBuilder[]}}
 */
function buildExpansion(fetchedMessage) {
	const guideButton = new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setLabel('メッセージを見る')
			.setURL(fetchedMessage.url)
			.setStyle(ButtonStyle.Link),
		new ButtonBuilder()
			.setCustomId('cancel')
			.setEmoji('🗑️')
			.setStyle(ButtonStyle.Secondary),
	);
	const notificationButton = new ActionRowBuilder();

	const embed = new EmbedBuilder()
		.setURL(fetchedMessage.url)
		//contentに何もなければゼロ幅スペースを入力
		.setDescription(fetchedMessage.content || '​')
		.setAuthor({
			name: fetchedMessage.author.tag,
			iconURL: fetchedMessage.author.displayAvatarURL(),
		})
		.setColor(0x4d4df7)
		.setTimestamp(new Date(fetchedMessage.createdTimestamp));

	// 添付ファイル関連処理
	const imageEmbeds = [];
	if (fetchedMessage.attachments.size > 0) {
		const attachedImages = [...fetchedMessage.attachments.values()].filter(
			(attachment) => attachment.contentType?.startsWith('image/'),
		);

		if (attachedImages.length === 1) {
			embed.setImage(attachedImages[0].url);
		} else if (attachedImages.length >= 2) {
			// 同じURLのEmbedはDiscord上でギャラリー表示されるため、画像ごとにEmbedを追加する(表示は4枚まで)
			for (const image of attachedImages) {
				imageEmbeds.push({
					url: fetchedMessage.url,
					image: { url: image.url },
				});
			}
		}
		if (attachedImages.length > 4) {
			notificationButton.addComponents(
				warningButton('dummy0', '元メッセージに5枚以上の画像あり'),
			);
		}
		if (fetchedMessage.attachments.size !== attachedImages.length) {
			notificationButton.addComponents(
				warningButton('dummy1', '元メッセージに画像以外の添付ファイルあり'),
			);
		}
	}

	// 埋め込みがある場合
	if (fetchedMessage.embeds.length) {
		notificationButton.addComponents(
			warningButton('dummy2', '元メッセージに埋め込みあり'),
		);
	}

	return {
		embeds: [embed, ...imageEmbeds.slice(0, 4)],
		components: notificationButton.components.length
			? [guideButton, notificationButton]
			: [guideButton],
	};
}

/**
 * メッセージ内のDiscordメッセージリンクを展開する関数
 * 同一サーバー内のメッセージのみ展開する。
 * @param {object} client discord.jsのClientオブジェクト
 * @param {object} message リンクを含むMessageオブジェクト
 * @returns {Promise<void>}
 */
async function expandMessageLink(client, message) {
	const matches = MESSAGE_URL_REGEX.exec(message.content);
	if (!matches) return;

	const [url, guildId, channelId, messageId] = matches;

	// セキュリティチェック: 異なるサーバーのメッセージは展開しない
	if (guildId !== message.guild.id) return;

	try {
		const channel = await client.channels.fetch(channelId);
		const fetchedMessage = await channel.messages.fetch(messageId);

		await message.channel.send(buildExpansion(fetchedMessage));

		// メッセージリンクだけが投稿された場合は、元のメッセージを削除する
		if (url === message.content) {
			await message.delete().catch(() => {});
		}
	} catch (err) {
		Sentry.setTag('Error Point', 'messageExpansion');
		Sentry.captureException(err);
	}
}

module.exports = { expandMessageLink };
