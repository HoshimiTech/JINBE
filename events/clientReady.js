const { ActivityType, REST, Routes } = require('discord.js');
const userDB = require('../models/user_db.js');
const serverDB = require('../models/server_db.js');
const { birthdayCheck } = require('../lib/birthday_celebrate.js');
const cron = require('node-cron');
const os = require('node:os');
const Sentry = require('@sentry/node');
// for using sentry
require('../instrument');

const token = process.env.bot_token;
const readyNotificationChannelID = process.env.readyNotificationChannelID;
const errorNotificationChannelID = process.env.errorNotificationChannelID;

module.exports = async (client) => {
	const rest = new REST({ version: '10' }).setToken(token);
	(async () => {
		try {
			await rest.put(Routes.applicationCommands(client.user.id), {
				body: await client.commands,
			});
			console.log('スラッシュコマンドの再読み込みに成功しました。');
		} catch (err) {
			console.log(
				`❌ スラッシュコマンドの再読み込み時にエラーが発生しました。`,
			);
			Sentry.captureException(err);
		}
	})();

	console.log(`${client.user.username}への接続に成功しました。`);

	//シャットダウン中に導入されたサーバーを登録
	const allGuilds = await client.guilds.cache.map((guild) => guild.id);
	const allServerData = await serverDB.find();
	const allServerDataIDs = allServerData.map((data) => data._id);
	for (const guildId of allGuilds) {
		//全DBのデータ内に参加中のサーバーIDが含まれない場合は登録処理を行う。
		if (!allServerDataIDs.includes(guildId)) {
			try {
				await serverDB.create({
					_id: guildId,
					birthday_celebrate: {
						channelID: null,
						status: false,
					},
					message_expand: true,
					url_check: {
						status: true,
						warnUnknownStatusURL: false,
					},
				});
				console.log(
					'シャットダウン中に招待されたサーバーのデータを作成しました。',
				);
			} catch (err) {
				Sentry.captureException(err);
				client.channels.cache
					.get(errorNotificationChannelID)
					.send(
						'内部エラーが発生しました。\n新サーバーの登録時にエラーが発生しました。コンソールを確認してください。',
					);
			}
		}
	}

	//シャットダウン中に退出されたサーバーのデータ削除
	for (const id of allServerDataIDs) {
		//全参加中のサーバーの中で、データベースに登録されていないサーバーIDが含まれる場合は登録削除処理を行う。
		if (!allGuilds.includes(id)) {
			try {
				const data = await serverDB.findById(id);
				if (data) await data.deleteOne();
				console.log(
					'シャットダウン中に退出したサーバーのデータを削除しました。',
				);
			} catch (err) {
				Sentry.captureException(err);
				client.channels.cache
					.get(errorNotificationChannelID)
					.send(
						'内部エラーが発生しました。\nサーバーの削除時にエラーが発生しました。コンソールを確認してください。',
					);
			}
		}
	}

	birthdayCheck(client); //起動時に実行

	cron.schedule(
		'15 8 * * *',
		() => {
			//8:15に実行
			birthdayCheck(client);
		},
		{
			timezone: 'Asia/Tokyo',
		},
	);

	cron.schedule(
		'15 13 * * *',
		() => {
			//13:15に実行
			birthdayCheck(client);
		},
		{
			timezone: 'Asia/Tokyo',
		},
	);

	cron.schedule(
		'45 15 * * *',
		() => {
			//15:45に実行
			birthdayCheck(client);
		},
		{
			timezone: 'Asia/Tokyo',
		},
	);

	cron.schedule(
		'59 23 31 12 *',
		async () => {
			//12/31 23:59にリセット
			try {
				const allUsers = await userDB.find({ finished: true });

				for (const user of allUsers) {
					user.finished = false;
					await user.save();
				}

				console.log('年末の誕生日statusのリセットが完了しました。');
			} catch (err) {
				Sentry.setTag('Error Point', 'birthdayStatusReset');
				Sentry.captureException(err);
				try {
					await client.channels.cache
						.get(errorNotificationChannelID)
						?.send(
							'内部エラーが発生しました。\n年末の誕生日statusのリセット時にエラーが発生しました。コンソールを確認してください。',
						);
				} catch (notifyErr) {
					Sentry.captureException(notifyErr);
				}
			}
		},
		{
			timezone: 'Asia/Tokyo',
		},
	);
	//////////////////////////////////////////////

	setInterval(() => {
		client.user.setActivity(
			`所属サーバー数は、${client.guilds.cache.size}サーバー｜Ping値は、${
				client.ws.ping
			}ms｜${
				os.type().includes('Windows') ? '開発環境' : 'koyeb.com'
			}で起動中です`,
			{ type: ActivityType.Listening },
		);
	}, 10000);

	const readyChannel = await client.channels
		.fetch(readyNotificationChannelID)
		.catch(() => null);
	if (readyChannel && typeof readyChannel.send === 'function') {
		readyChannel.send(
			`${
				os.type().includes('Windows') ? '開発環境' : 'koyeb.com'
			}で起動しました！`,
		);
	}
};
