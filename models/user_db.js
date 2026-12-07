const mongoose = require('mongoose'); //mongoDBを使用するためのおまじない

const profileSchema = new mongoose.Schema(
	{
		_id: { type: String }, //ユーザーID(桁数の都合上Stringで管理する)
		serverIDs: [{ type: String }], //誕生日を祝うサーバーID(桁数の都合上Stringで管理する。ユーザーDBにサーバーIDを保持することで、サーバーごとの誕生日祝いの有効/無効を管理する)
		birthday_month: { type: Number }, //誕生月
		birthday_day: { type: Number }, //誕生日
		finished: { type: Boolean }, //誕生日を迎えたかどうか
	},
	{
		versionKey: false,
	},
);

const model = mongoose.model('user', profileSchema);

module.exports = model;
