const mongoose = require('mongoose');

const GuessNumberSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  channelId: { type: String, required: true },
  messageId: { type: String, required: true },
  targetNumber: { type: Number, required: true },
  prize: { type: String, default: '200 Robux' },
  startTime: { type: String, default: '[Time]' },
  scheduledAt: { type: Date, default: null },
  started: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  winnerId: { type: String, default: null },
  endedAt: { type: Date, default: null },
});

module.exports = mongoose.models.GuessNumber || mongoose.model('GuessNumber', GuessNumberSchema);
