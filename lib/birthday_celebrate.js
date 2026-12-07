// for using sentry
require('../instrument');

const userDB = require('../models/user_db.js');
const serverDB = require('../models/server_db.js');
const Sentry = require('@sentry/node');

const botOwner = process.env.botOwner;
const errorNotificationChannelID = process.env.errorNotificationChannelID;

/**
 * このコードを実行した日に誕生日を迎えた人がいるかどうかを確認し、誕生日を祝う処理を行う関数
 * @param {object} client discord.jsのClientオブジェクト
 * @returns
 */
async function birthdayCheck(client) {
	// 日本時間での今日の月日を取得する
	const todayParts = Object.fromEntries(
		new Intl.DateTimeFormat('en-US', {
			timeZone: 'Asia/Tokyo',
			month: 'numeric',
			day: 'numeric',
		})
			.formatToParts(new Date())
			.map((part) => [part.type, part.value]),
	);
	const todayMonth = Number(todayParts.month);
	const todayDay = Number(todayParts.day);
	const model = await userDB.find({
		birthday_month: todayMonth,
		birthday_day: todayDay,
		finished: false,
	});

	if (!model.length) {
		console.log(
			`祝福されていない、今日(${todayMonth}月${todayDay}日)誕生日の人は確認できませんでした。`,
		);
		return;
	}

	// 誕生日を迎えた全ユーザー分ループする
	for (const key in model) {
		// めでたい人の情報を取得して定義
		const celebrateServerIDs = model[key].serverIDs;
		const birthdayUserID = model[key]._id;
		let userDataWasDeleted = false;
		const uncelebratedServers = [];

		// 全サーバーにおいて、誕生日を祝う処理を行う
		for (const celebrateServerID of celebrateServerIDs) {
			const serverInfo = await serverDB.findById(celebrateServerID);
			const birthdayCelebrateStatus = serverInfo?.birthday_celebrate?.status;
			const birthdayCelebrateChannelID =
				serverInfo?.birthday_celebrate?.channelID;
			// サーバー情報が取得できなかった場合
			if (
				!serverInfo ||
				(birthdayCelebrateStatus !== true && birthdayCelebrateStatus !== false)
			) {
				uncelebratedServers.push({
					serverId: celebrateServerID,
					serverName:
						client.guilds.cache.get(celebrateServerID)?.name ||
						'不明なサーバー',
				});

				// サーバー情報が取得できなかった場合は、ユーザーDBのserverIDsから当該サーバーのIDを削除する
				model[key].serverIDs = model[key].serverIDs.filter((serverID) => {
					return serverID !== celebrateServerID;
				});
				try {
					await model[key].save();

					// serverIDsが何もなければ、ユーザーデータを削除する
					if (model[key].serverIDs.length === 0) {
						await model[key].deleteOne();
						userDataWasDeleted = true;
						break; // 内側のループを抜ける
					}
				} catch (err) {
					Sentry.setTag('Error Point', 'unregisteredBirthdayFromUnknownServer');
					Sentry.captureException(err);
				}
			} else {
				// このサーバーで誕生日を祝う機能が無効の場合は何もしない
				if (!birthdayCelebrateStatus || !birthdayCelebrateChannelID) continue;

				//誕生日を祝う
				const celebrateChannel = await client.channels
					.fetch(birthdayCelebrateChannelID)
					.catch(() => null);
				if (!celebrateChannel || typeof celebrateChannel.send !== 'function') {
					continue;
				}

				await celebrateChannel
					.send({
						content: `<@${birthdayUserID}>`,
						embeds: [
							{
								title: 'お誕生日おめでとうございます！',
								description: `今日は、<@${birthdayUserID}>さんのお誕生日です！`,
								color: 0xff00ff,
								thumbnail: {
									url: 'attachment://happy_birthday.png',
								},
							},
						],
						files: [
							{
								attachment: './images/jinbe_ome.png',
								name: 'happy_birthday.png',
							},
						],
					})
					.catch((err) => {
						Sentry.setTag('Error Point', 'sendBirthdayCelebration');
						Sentry.captureException(err);
					});
			}
		}

		// 誕生日が祝えなかったサーバーをまとめて通知する
		if (uncelebratedServers.length > 0) {
			try {
				const celebratedUser = await client.users.fetch(birthdayUserID);

				await celebratedUser
					.send(
						`🎉お誕生日おめでとうございます！🎉\n\n以下のサーバーにおいて、サーバーデータの取得に失敗したため、誕生日を祝うことができませんでした。\nサーバー管理者に再設定を依頼してください。\n\n※なお、あなたのこのメッセージをもって、このサーバーに関連付けされたあなたの誕生日情報は削除されます。サーバー管理者が再設定したら、あなた自身も再度設定してください。\n\n${uncelebratedServers.map((server) => `- ${server.serverName} (${server.serverId})`).join('\n')}`,
					)
					.catch((err) => {
						// エラーコード50007: ユーザーにDMを送信できません
						// エラーコード10013: ユーザーが見つかりません
						if (err.code === 50007 || err.code === 10013) {
							return;
						}
						// それ以外のエラーは再スロー（外側のtry/catchとSentryでキャッチされる）
						throw err;
					});
			} catch (err) {
				Sentry.setTag('Error Point', 'notifyUserBirthdayCelebrationDisabled');
				Sentry.captureException(err);
			}
		}

		// データが削除された場合は、ユーザーデータのステータス更新をスキップ
		if (userDataWasDeleted) continue;

		//status更新
		model[key].finished = true;
		try {
			await model[key].save();
		} catch (err) {
			Sentry.setTag('Error Point', 'birthdayStatusUpdateWhenCelebrated');
			Sentry.captureException(err);
			client.channels.cache
				.get(errorNotificationChannelID)
				?.send(
					`<@${botOwner}>\n誕生日statusの更新時にエラーが発生しました。コンソールを確認してください。\n\nエラー情報: ユーザーID: ${birthdayUserID}`,
				);
		}
	}
}

/**
 * 誕生日を登録・更新する関数
 * @param {object} interaction discord.jsのInteractionオブジェクト(deferReply済みであること)
 * @param {number} newBirthdayMonth 誕生月
 * @param {number} newBirthdayDay 誕生日
 * @returns {Promise<void>}
 */
async function registerBirthday(interaction, newBirthdayMonth, newBirthdayDay) {
	const errorEmbed = (description) => ({
		embeds: [{ title: 'エラー！', description, color: 0xff0000 }],
	});

	if (
		!Number.isInteger(newBirthdayMonth) ||
		newBirthdayMonth < 1 ||
		newBirthdayMonth > 12
	) {
		await interaction.editReply(
			errorEmbed(
				'1年は1～12月までしか存在しません。\n正しい月日を使用して再度お試しください。',
			),
		);
		return;
	}

	// 2月29日を登録できるようにするために、うるう年の日付データを取得する。
	const lastDay = new Date(2020, newBirthdayMonth, 0).getDate();
	if (
		!Number.isInteger(newBirthdayDay) ||
		newBirthdayDay < 1 ||
		newBirthdayDay > lastDay
	) {
		await interaction.editReply(
			errorEmbed(
				`${newBirthdayMonth}月には、最大で${lastDay}日までしか存在しません。\n正しい月日を使用して再度お試しください。`,
			),
		);
		return;
	}

	const userId = interaction.user.id;
	const guildId = interaction.guild.id;

	try {
		const user = await userDB.findById(userId);

		if (!user) {
			// ユーザーDBに居ない場合は、新規登録
			await userDB.create({
				_id: userId,
				serverIDs: [guildId],
				birthday_month: newBirthdayMonth,
				birthday_day: newBirthdayDay,
				finished: false,
			});
			await interaction.editReply({
				embeds: [
					{
						title: '新規登録完了！',
						description: `あなたの誕生日を\`${newBirthdayMonth}月${newBirthdayDay}日\`に設定しました。`,
						color: 0x0000ff,
					},
				],
			});
			return;
		}

		// ユーザーDBに居る場合は、更新手続きを行う。
		const alreadyRegistered = user.serverIDs.includes(guildId);
		const oldMonth = user.birthday_month;
		const oldDay = user.birthday_day;

		if (!alreadyRegistered) user.serverIDs.push(guildId);
		user.birthday_month = newBirthdayMonth;
		user.birthday_day = newBirthdayDay;
		user.finished = false;
		await user.save();

		await interaction.editReply({
			embeds: [
				{
					title: alreadyRegistered
						? '全サーバーにおける、誕生日の更新が完了しました！'
						: 'このサーバーでのあなたの誕生日を祝う設定を有効にし、全サーバーにおける、誕生日の更新が完了しました！',
					description: `あなたの誕生日を\`${oldMonth}月${oldDay}日\`から\`${newBirthdayMonth}月${newBirthdayDay}日\`に更新しました。`,
					color: 0x10ff00,
				},
			],
		});
	} catch (err) {
		Sentry.setTag('Error Point', 'registerBirthday');
		Sentry.captureException(err);
		await interaction.editReply(
			`申し訳ございません。内部エラーが発生しました。\n開発者(<@${botOwner}>)が対応しますので、しばらくお待ちください。`,
		);
	}
}

module.exports = { birthdayCheck, registerBirthday };
