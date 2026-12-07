const { MessageFlags, SlashCommandBuilder } = require('discord.js');
const serverDB = require('../models/server_db.js');
const { registerBirthday } = require('../lib/birthday_celebrate.js');
require('dotenv').config({ quiet: true });
const Sentry = require('@sentry/node');
// for using sentry
require('../instrument');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('birthday_register')
		.setDescription('🔧誕生日を登録・更新しよう！')
		.addNumberOption((option) =>
			option
				.setName('month')
				.setDescription('誕生月を入力してください（半角数字で入力）')
				.setRequired(true),
		)
		.addNumberOption((option) =>
			option
				.setName('day')
				.setDescription('誕生日を入力してください(半角数字で入力)')
				.setRequired(true),
		),

	run: async (client, interaction) => {
		try {
			//誕生日を祝う機能が使えるか確認
			const server = await serverDB.findById(interaction.guild.id);
			if (!server) {
				return interaction.reply({
					content: `申し訳ございません。本BOTの新規サーバー登録が正常に行われなかった可能性があります。\n一度サーバーからkickして、[このURL](https://discord.com/oauth2/authorize?client_id=${client.user.id}&permissions=274878024832&integration_type=0&scope=bot+applications.commands)から再招待をお願い致します。`,
					flags: MessageFlags.Ephemeral,
				});
			}

			const birthdayCelebrateStatus = server.birthday_celebrate.status;

			if (!birthdayCelebrateStatus) {
				return interaction.reply({
					content:
						'申し訳ございません。このサーバーでは誕生日を祝う機能が利用できません。\nあなたがサーバーの管理者である場合は、`/server_setting`コマンドから設定を有効にできます。',
					flags: MessageFlags.Ephemeral,
				});
			} else {
				await interaction.deferReply({ flags: MessageFlags.Ephemeral });

				// スラッシュコマンドの入力情報を取得
				const newBirthdayMonth = interaction.options.getNumber('month');
				const newBirthdayDay = interaction.options.getNumber('day');

				// 誕生日情報を登録する
				await registerBirthday(interaction, newBirthdayMonth, newBirthdayDay);
			}
		} catch (err) {
			Sentry.setTag('Error Point', 'birthdayRegister');
			Sentry.captureException(err);
		}
	},
};
