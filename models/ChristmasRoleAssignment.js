const mongoose = require('mongoose');

const ChristmasRoleAssignmentSchema = new mongoose.Schema({
  guildId: { type: String, required: true },
  userId: { type: String, required: true },
  roleId: { type: String, required: true },
  expiresAt: { type: Date, required: true },
});

ChristmasRoleAssignmentSchema.index({ guildId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.models.ChristmasRoleAssignment ||
  mongoose.model('ChristmasRoleAssignment', ChristmasRoleAssignmentSchema);
