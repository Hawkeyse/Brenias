const mongoose = require('mongoose');

const ChristmasHuntSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  channelId: { type: String, required: true },
  active: { type: Boolean, default: true },
  status: { type: String, enum: ['preparing', 'posting', 'running', 'cooldown', 'complete', 'stopped'], default: 'preparing' },
  day: { type: Number, default: 1 },
  messageId: { type: String, default: null },
  targetEmojiId: { type: String, default: null },
  winnerId: { type: String, default: null },
  nextRoundAt: { type: Date, default: null },
});

module.exports = mongoose.models.ChristmasHunt || mongoose.model('ChristmasHunt', ChristmasHuntSchema);
