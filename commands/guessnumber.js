const {
  ActionRowBuilder,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const GuessNumber = require('../models/GuessNumber');

const SETUP_MODAL_ID = 'guessnumber_setup_modal';
const GIFT_EMOJI = '<a:286053cyangift:1576972613610242088>';
const RANGE_EMOJI = '<:636430hash:1577016969004195951>';
const CLOCK_EMOJI = '<:277007bell:1576972604852412526>';
const MAX_TIMEOUT_MS = 2147483647;
const ADMIN_ROLE_IDS = [
  '716731375411134555',
  '716804233441312841',
  '813911857924276294',
];

function hasAdminAccess(interaction) {
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
    ADMIN_ROLE_IDS.some(roleId => interaction.member?.roles?.cache?.has(roleId))
  );
}

function buildSetupModal() {
  const modal = new ModalBuilder()
    .setCustomId(SETUP_MODAL_ID)
    .setTitle('Set Up Guess the Number');

  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('guessnumber_number')
        .setLabel('Winning number (1-100)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Enter a number from 1 to 100')
        .setRequired(true)
        .setMinLength(1)
        .setMaxLength(3)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('guessnumber_start_time')
        .setLabel('Start date/time (ISO 8601 with timezone)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('2026-12-01T19:30-05:00')
        .setRequired(true)
        .setMaxLength(35)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('guessnumber_prize')
        .setLabel('Prize or reward')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('For example: 200 Robux — leave blank for no reward')
        .setRequired(false)
        .setMaxLength(100)
    )
  );

  return modal;
}

function parseScheduledAt(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|([+-])(\d{2}):(\d{2}))$/i.exec(value);
  if (!match) return null;

  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , , offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText || 0);
  const offsetHour = Number(offsetHourText || 0);
  const offsetMinute = Number(offsetMinuteText || 0);

  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59 ||
      offsetHour > 23 || offsetMinute > 59) {
    return null;
  }

  const calendarDate = new Date(0);
  calendarDate.setUTCFullYear(year, month - 1, day);
  calendarDate.setUTCHours(hour, minute, second, 0);
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    return null;
  }

  const scheduledAt = new Date(value);
  return Number.isNaN(scheduledAt.getTime()) ? null : scheduledAt;
}

function buildAnnouncementEmbed(prize, scheduledAt) {
  const timestamp = Math.floor(scheduledAt.getTime() / 1000);
  return new EmbedBuilder()
    .setColor(0xF1C40F)
    .setTitle('🎯 GUESS THE NUMBER IS COMING!')
    .setDescription(
      "Think you've got what it takes? Join our Guess the Number event!\n\n" +
      `${GIFT_EMOJI} **Prize:** ${prize || 'No reward'}\n` +
      `${RANGE_EMOJI} **Number Range:** 1-100\n` +
      `${CLOCK_EMOJI} **Start Time:** <t:${timestamp}:F> (<t:${timestamp}:R>)`
    );
}

function buildGameStartedEmbed() {
  return new EmbedBuilder()
    .setColor(0x57F287)
    .setTitle('🎯 THE GAME IS LIVE!')
    .setDescription('Start guessing a number from **1 to 100**!');
}

function buildWinnerEmbed(winner, prize) {
  const rewardText = prize
    ? `You guessed the correct number and won **${prize}!**\n\n` +
      '🎫 **Please create a ticket to claim your reward.** Our team will assist you!'
    : 'You guessed the correct number and won the game! 🏆';

  return new EmbedBuilder()
    .setColor(0x57F287)
    .setTitle('🎉 WE HAVE A WINNER!')
    .setDescription(`Congratulations, ${winner}! 🏆\n\n${rewardText}`);
}

function buildGameOverEmbed() {
  return new EmbedBuilder()
    .setColor(0xED4245)
    .setTitle('🔒 GAME OVER!')
    .setDescription('This game has ended.');
}

async function lockChannel(channel, guild) {
  await channel.permissionOverwrites.edit(guild.roles.everyone, {
    SendMessages: false,
  }, { reason: 'Guess the Number game ended' });

  for (const role of guild.roles.cache.values()) {
    if (role.id === guild.roles.everyone.id || role.managed) continue;

    const overwrite = channel.permissionOverwrites.cache.get(role.id);
    if (overwrite?.allow.has(PermissionFlagsBits.SendMessages)) {
      await channel.permissionOverwrites.edit(role, {
        SendMessages: false,
      }, { reason: 'Guess the Number game ended' });
    }
  }
}

async function startScheduledGame(client, game) {
  const remaining = game.scheduledAt.getTime() - Date.now();
  if (remaining > 0) {
    setTimeout(() => {
      startScheduledGame(client, game).catch(error => {
        console.error('[guessnumber] Could not start scheduled game:', error);
      });
    }, Math.min(remaining, MAX_TIMEOUT_MS));
    return;
  }

  const startedGame = await GuessNumber.findOneAndUpdate(
    { _id: game._id, active: true, started: false, scheduledAt: { $lte: new Date() } },
    { $set: { started: true } },
    { new: true }
  );
  if (!startedGame) return;

  const channel = await client.channels.fetch(startedGame.channelId);
  await channel.send({ embeds: [buildGameStartedEmbed()] });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('guessnumber')
    .setDescription('Set up a Guess the Number event.')
    .setDefaultMemberPermissions(null),

  async execute(interaction) {
    if (!interaction.inGuild() || !hasAdminAccess(interaction)) {
      return interaction.reply({
        content: 'Only server administrators can set up this event.',
        ephemeral: true,
      });
    }
    await interaction.showModal(buildSetupModal());
  },

  async submitSetup(interaction) {
    if (!interaction.inGuild() || !hasAdminAccess(interaction)) {
      return interaction.reply({
        content: 'Only server administrators can set up this event.',
        ephemeral: true,
      });
    }

    const rawNumber = interaction.fields.getTextInputValue('guessnumber_number').trim();
    const targetNumber = Number(rawNumber);
    const rawStartTime = interaction.fields.getTextInputValue('guessnumber_start_time').trim();
    const scheduledAt = parseScheduledAt(rawStartTime);
    const rawPrize = interaction.fields.getTextInputValue('guessnumber_prize').trim();
    const prize = /^(no reward|none|n\/a)$/i.test(rawPrize) ? '' : rawPrize;

    if (!/^\d{1,3}$/.test(rawNumber) || targetNumber < 1 || targetNumber > 100) {
      return interaction.reply({
        content: 'The winning number must be a whole number from 1 to 100. Please run `/guessnumber` again.',
        ephemeral: true,
      });
    }

    if (!scheduledAt || scheduledAt.getTime() <= Date.now()) {
      return interaction.reply({
        content: 'Enter a future start date and time in ISO 8601 format with a timezone, such as `2026-12-01T19:30-05:00`. Please run `/guessnumber` again.',
        ephemeral: true,
      });
    }

    const existingGame = await GuessNumber.findOne({
      guildId: interaction.guildId,
      active: true,
    });
    if (existingGame) {
      return interaction.reply({
        content: 'A Guess the Number game is already active in this server.',
        ephemeral: true,
      });
    }

    let game;
    try {
      game = await GuessNumber.findOneAndUpdate(
        { guildId: interaction.guildId, active: false },
        {
          $set: {
            channelId: interaction.channelId,
            messageId: 'pending',
            targetNumber,
            prize,
            startTime: rawStartTime,
            scheduledAt,
            started: false,
            active: true,
            winnerId: null,
            endedAt: null,
          },
        },
        { new: true }
      );

      if (!game) {
        game = await GuessNumber.create({
          guildId: interaction.guildId,
          channelId: interaction.channelId,
          messageId: 'pending',
          targetNumber,
          prize,
          startTime: rawStartTime,
          scheduledAt,
          started: false,
          active: true,
        });
      }
    } catch (error) {
      if (error.code === 11000) {
        return interaction.reply({
          content: 'A Guess the Number game is already active in this server.',
          ephemeral: true,
        });
      }
      throw error;
    }

    try {
      const announcement = await interaction.channel.send({
        embeds: [buildAnnouncementEmbed(prize, scheduledAt)],
      });
      await GuessNumber.updateOne(
        { _id: game._id, active: true },
        { $set: { messageId: announcement.id } }
      );
    } catch (error) {
      await GuessNumber.updateOne(
        { _id: game._id, active: true },
        { $set: { active: false } }
      );
      throw error;
    }

    startScheduledGame(interaction.client, game).catch(error => {
      console.error('[guessnumber] Could not schedule game start:', error);
    });

    return interaction.reply({
      content: `The event is scheduled to start <t:${Math.floor(scheduledAt.getTime() / 1000)}:F> in this channel${prize ? ` with **${prize}** as the prize` : ' with no reward'}.`,
      ephemeral: true,
    });
  },

  async resumeScheduledGames(client) {
    await GuessNumber.updateMany(
      { active: true, started: { $exists: false } },
      { $set: { started: true } }
    );
    const scheduledGames = await GuessNumber.find({
      active: true,
      started: false,
      scheduledAt: { $ne: null },
    });
    for (const game of scheduledGames) {
      startScheduledGame(client, game).catch(error => {
        console.error(`[guessnumber] Could not resume scheduled game ${game._id}:`, error);
      });
    }
  },

  buildWinnerEmbed,
  buildGameStartedEmbed,
  buildGameOverEmbed,
  lockChannel,
  parseScheduledAt,
  buildSetupModal,
  SETUP_MODAL_ID,
};
