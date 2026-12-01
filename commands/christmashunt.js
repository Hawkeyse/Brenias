const {
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const ChristmasHunt = require('../models/ChristmasHunt');

const GAME_CHANNEL_ID = '1576966711968665660';
const ROUND_COUNT = 12;
const ROUND_DELAY_MS = 24 * 60 * 60 * 1000;
const MAX_TIMEOUT_MS = 2147483647;
const ADMIN_ROLE_IDS = [
  '716731375411134555',
  '716804233441312841',
  '813911857924276294',
];
const CHRISTMAS_EMOJIS = [
  { id: '1576972653779095552', text: '<:932375candycane:1576972653779095552>' },
  { id: '1576972642857000991', text: '<:789866santaclaus:1576972642857000991>' },
  { id: '1576972624733667532', text: '<:450056snowflake:1576972624733667532>' },
  { id: '1576972602897862727', text: '<:231179trumpet:1576972602897862727>' },
  { id: '1576972564775964865', text: '<:20039treecool:1576972564775964865>' },
  { id: '1576972555800150217', text: '<:8589xmaspink12:1576972555800150217>' },
  { id: '1576972545658458194', text: '<a:5835_aniholidaylights:1576972545658458194>' },
];

function hasAdminAccess(interaction) {
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
    ADMIN_ROLE_IDS.some(roleId => interaction.member?.roles?.cache?.has(roleId))
  );
}

function buildRoundEmbed(day) {
  return new EmbedBuilder()
    .setColor(0xC62828)
    .setTitle(`🎁 12 Days of Christmas • Day ${day}`)
    .setDescription('Find the hidden Christmas emote and react to this message with it. The first correct reaction wins!');
}

function buildWinnerEmbed(day, userId) {
  return new EmbedBuilder()
    .setColor(0x57F287)
    .setTitle('🎉 We have a winner!')
    .setDescription(`Congratulations, <@${userId}>! You found the hidden emote for Day ${day}!`);
}

function buildCompleteEmbed() {
  return new EmbedBuilder()
    .setColor(0xF1C40F)
    .setTitle('🎄 12 Days of Christmas complete!')
    .setDescription('Thanks for playing the Christmas emote hunt!');
}

function buildAdminNotice(title, description, color = 0x5865F2) {
  return new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description);
}

async function postRound(client, gameId) {
  const game = await ChristmasHunt.findOneAndUpdate(
    { _id: gameId, active: true, status: 'preparing' },
    { $set: { status: 'posting' } },
    { new: true }
  );
  if (!game) return;

  let message;
  try {
    const channel = await client.channels.fetch(game.channelId);
    if (!channel?.isTextBased()) {
      throw new Error(`Christmas hunt channel ${game.channelId} is not text-based`);
    }

    const emoji = CHRISTMAS_EMOJIS[(game.day - 1) % CHRISTMAS_EMOJIS.length];
    message = await channel.send({
      content: `||${emoji.text}||`,
      embeds: [buildRoundEmbed(game.day)],
      allowedMentions: { parse: [] },
    });

    const savedMessage = await ChristmasHunt.updateOne(
      { _id: game._id, active: true, status: 'posting' },
      { $set: { status: 'running', messageId: message.id, targetEmojiId: emoji.id } }
    );
    if (!savedMessage.matchedCount) await message.delete();
  } catch (error) {
    await ChristmasHunt.updateOne(
      { _id: game._id, active: true, status: 'posting' },
      { $set: { status: 'preparing' } }
    );
    throw error;
  }
}

function scheduleNextRound(client, gameId, nextRoundAt) {
  const remaining = nextRoundAt.getTime() - Date.now();
  setTimeout(async () => {
    try {
      if (nextRoundAt.getTime() > Date.now()) {
        scheduleNextRound(client, gameId, nextRoundAt);
        return;
      }

      const game = await ChristmasHunt.findOneAndUpdate(
        {
          _id: gameId,
          active: true,
          status: 'cooldown',
          day: { $lt: ROUND_COUNT },
          nextRoundAt: { $lte: new Date() },
        },
        {
          $inc: { day: 1 },
          $set: {
            status: 'preparing',
            messageId: null,
            targetEmojiId: null,
            winnerId: null,
            nextRoundAt: null,
          },
        },
        { new: true }
      );
      if (game) await postRound(client, game._id);
    } catch (error) {
      console.error('[christmashunt] Could not start the next round:', error);
    }
  }, Math.max(0, Math.min(remaining, MAX_TIMEOUT_MS)));
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('christmashunt')
    .setDescription('Manage the 12 Days of Christmas emote hunt.')
    .setDefaultMemberPermissions(null)
    .addSubcommand(sub =>
      sub.setName('start').setDescription('Open the public game channel and start Day 1.')
    )
    .addSubcommand(sub =>
      sub.setName('stop').setDescription('Stop the Christmas emote hunt.')
    )
    .addSubcommand(sub =>
      sub.setName('status').setDescription('Check the current Christmas hunt round.')
    )
    .addSubcommand(sub =>
      sub.setName('reveal').setDescription('Privately reveal the hidden emote for the current round.')
    ),

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        embeds: [buildAdminNotice('Christmas Hunt', 'This command can only be used in a server.', 0xED4245)],
        ephemeral: true,
      });
    }

    const subcommand = interaction.options.getSubcommand();
    const isAuthorized = subcommand === 'reveal'
      ? interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
      : hasAdminAccess(interaction);
    if (!isAuthorized) {
      return interaction.reply({
        embeds: [buildAdminNotice(
          'Christmas Hunt',
          subcommand === 'reveal'
            ? 'Only server administrators can reveal the hidden emote.'
            : 'Only admins and designated staff can manage this event.',
          0xED4245
        )],
        ephemeral: true,
      });
    }

    await interaction.deferReply({ ephemeral: true });

    if (subcommand === 'start') {
      const existing = await ChristmasHunt.findOne({
        guildId: interaction.guildId,
        active: true,
      });
      if (existing) {
        if (existing.status === 'preparing') {
          await postRound(interaction.client, existing._id);
          await interaction.deleteReply().catch(error => {
            console.error('[christmashunt] Could not remove the private command acknowledgement:', error);
          });
          return;
        }
        return interaction.editReply({
          embeds: [buildAdminNotice('Christmas Hunt already running', `Day ${existing.day} is currently ${existing.status}.`)],
        });
      }

      const channel = await interaction.client.channels.fetch(GAME_CHANNEL_ID);
      if (channel?.guildId !== interaction.guildId ||
          !channel?.isTextBased() || !channel.permissionOverwrites) {
        return interaction.editReply({
          embeds: [buildAdminNotice('Game channel unavailable', 'The configured public game channel could not be found.', 0xED4245)],
        });
      }

      await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
        ViewChannel: true,
        ReadMessageHistory: true,
        SendMessages: true,
      }, { reason: 'Opening the public Christmas emote hunt' });

      let game;
      try {
        game = await ChristmasHunt.findOneAndUpdate(
          { guildId: interaction.guildId, active: false },
          {
            $set: {
              channelId: GAME_CHANNEL_ID,
              active: true,
              status: 'preparing',
              day: 1,
              messageId: null,
              targetEmojiId: null,
              winnerId: null,
              nextRoundAt: null,
            },
          },
          { new: true }
        );
        if (!game) {
          game = await ChristmasHunt.create({
            guildId: interaction.guildId,
            channelId: GAME_CHANNEL_ID,
            active: true,
            status: 'preparing',
            day: 1,
          });
        }
      } catch (error) {
        if (error.code === 11000) {
          return interaction.editReply({
            embeds: [buildAdminNotice('Christmas Hunt already running', 'A Christmas emote hunt is already running.')],
          });
        }
        throw error;
      }

      await postRound(interaction.client, game._id);
      await interaction.deleteReply().catch(error => {
        console.error('[christmashunt] Could not remove the private command acknowledgement:', error);
      });
      return;
    }

    if (subcommand === 'stop') {
      const stopped = await ChristmasHunt.findOneAndUpdate(
        { guildId: interaction.guildId, active: true },
        { $set: { active: false, status: 'stopped', nextRoundAt: null } },
        { new: true }
      );
      return interaction.editReply({
        embeds: [buildAdminNotice(
          stopped ? 'Christmas Hunt stopped' : 'No active hunt',
          stopped ? 'The Christmas emote hunt has been stopped.' : 'There is no active Christmas emote hunt.'
        )],
      });
    }

    const game = await ChristmasHunt.findOne({
      guildId: interaction.guildId,
      active: true,
    });
    if (!game) {
      return interaction.editReply({
        embeds: [buildAdminNotice('No active hunt', 'There is no active Christmas emote hunt.')],
      });
    }

    if (subcommand === 'reveal') {
      const emoji = CHRISTMAS_EMOJIS.find(item => item.id === game.targetEmojiId)
        || CHRISTMAS_EMOJIS[(game.day - 1) % CHRISTMAS_EMOJIS.length];
      return interaction.editReply({
        embeds: [buildAdminNotice(
          `Day ${game.day} hidden emote`,
          `The hidden emote for this round is ${emoji.text}.`
        )],
      });
    }

    const status = game.status === 'cooldown'
      ? `Day ${game.day} was won. The next round starts in about a day.`
      : `Day ${game.day} of ${ROUND_COUNT} is ${game.status}.`;
    return interaction.editReply({
      embeds: [buildAdminNotice('Christmas Hunt status', status)],
    });
  },

  async handleReaction(reaction, user) {
    if (user.bot) return;
    if (reaction.partial) await reaction.fetch();
    if (reaction.message.partial) await reaction.message.fetch();
    if (!reaction.message.guildId || !reaction.emoji.id) return;

    const game = await ChristmasHunt.findOne({
      guildId: reaction.message.guildId,
      channelId: GAME_CHANNEL_ID,
      active: true,
      status: 'running',
      messageId: reaction.message.id,
      targetEmojiId: reaction.emoji.id,
      winnerId: null,
    });
    if (!game) return;

    const nextRoundAt = game.day < ROUND_COUNT
      ? new Date(Date.now() + ROUND_DELAY_MS)
      : null;
    const updated = await ChristmasHunt.findOneAndUpdate(
      {
        _id: game._id,
        active: true,
        status: 'running',
        messageId: reaction.message.id,
        targetEmojiId: reaction.emoji.id,
        winnerId: null,
      },
      {
        $set: {
          status: nextRoundAt ? 'cooldown' : 'complete',
          winnerId: user.id,
          nextRoundAt,
          active: Boolean(nextRoundAt),
        },
      },
      { new: true }
    );
    if (!updated) return;

    if (nextRoundAt) {
      scheduleNextRound(reaction.message.client, updated._id, nextRoundAt);
    }

    await reaction.message.channel.send({
      content: `🎉 <@${user.id}> found today's emote!`,
      embeds: [buildWinnerEmbed(updated.day, user.id)],
      allowedMentions: { users: [user.id] },
    });

    if (!nextRoundAt) {
      await reaction.message.channel.send({ embeds: [buildCompleteEmbed()] });
    }
  },

  async resume(client) {
    const games = await ChristmasHunt.find({ active: true });
    for (const game of games) {
      if (game.status === 'cooldown' && game.nextRoundAt) {
        scheduleNextRound(client, game._id, game.nextRoundAt);
      } else if (game.status === 'preparing' || game.status === 'posting') {
        if (game.status === 'posting') {
          await ChristmasHunt.updateOne(
            { _id: game._id, active: true, status: 'posting' },
            { $set: { status: 'preparing' } }
          );
        }
        await postRound(client, game._id);
      }
    }
  },
};
