const {
  ActionRowBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
} = require('discord.js');
const ChristmasRoleAssignment = require('../models/ChristmasRoleAssignment');

const SELECT_CUSTOM_ID = 'christmas_role_select';
const ROLE_EXPIRES_AT = new Date('2027-01-01T00:00:00.000Z');
const MAX_TIMEOUT_MS = 2147483647;
const RETRY_DELAY_MS = 5 * 60 * 1000;
const ADMIN_ROLE_IDS = [
  '716731375411134555',
  '716804233441312841',
  '813911857924276294',
];
const CHRISTMAS_ROLES = [
  { id: '1576965466230886532', name: 'Father Christmas' },
  { id: '1577042744277471323', name: 'Reindeer' },
  { id: '1577048612490453012', name: 'Santa Red' },
  { id: '1577043829318619278', name: 'Grinch' },
  { id: '1577042555411894292', name: 'Snowman' },
  { id: '1577043633557999687', name: 'Tree' },
  { id: '1577043061882486886', name: 'Snowflake' },
  { id: '1577045738473660568', name: 'Santa Blue' },
  { id: '1577043348613632112', name: 'Santa Black' },
  { id: '1577043366779289744', name: 'Santa Pick' },
  { id: '1577049979837751377', name: 'Star' },
];
const christmasRoleIds = new Set(CHRISTMAS_ROLES.map(role => role.id));
const selectionLocks = new Set();

function hasAdminAccess(interaction) {
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
    ADMIN_ROLE_IDS.some(roleId => interaction.member?.roles?.cache?.has(roleId))
  );
}

function buildNoticeEmbed(title, description, color = 0x5865F2) {
  return new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description);
}

function buildPanel() {
  const embed = new EmbedBuilder()
    .setColor(0xC62828)
    .setTitle('🎄 Christmas Roles')
    .setDescription(
      'Choose **one** Christmas role below. Choosing a different one will replace your current Christmas role.\n' +
      'These roles are temporary and will be removed on **January 1, 2027**.'
    )
    .addFields({
      name: 'Available roles',
      value: CHRISTMAS_ROLES.map(role => `<@&${role.id}>`).join(' • '),
    });

  const menu = new StringSelectMenuBuilder()
    .setCustomId(SELECT_CUSTOM_ID)
    .setPlaceholder('Choose one Christmas role')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(CHRISTMAS_ROLES.map(role => ({
      label: role.name,
      value: role.id,
      description: 'Temporary until January 1, 2027',
    })));

  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(menu)],
    allowedMentions: { parse: [] },
  };
}

async function scheduleExpiration(client, assignment, retryDelay) {
  const remaining = retryDelay === undefined
    ? assignment.expiresAt.getTime() - Date.now()
    : retryDelay;

  setTimeout(async () => {
    try {
      if (Date.now() < assignment.expiresAt.getTime()) {
        await scheduleExpiration(client, assignment);
        return;
      }

      const current = await ChristmasRoleAssignment.findOne({
        _id: assignment._id,
        expiresAt: { $lte: new Date() },
      });
      if (!current) return;

      let guild;
      try {
        guild = await client.guilds.fetch(current.guildId);
      } catch (error) {
        if (error.code === 10004) {
          await ChristmasRoleAssignment.deleteOne({ _id: current._id });
          return;
        }
        throw error;
      }

      let member;
      try {
        member = await guild.members.fetch(current.userId);
      } catch (error) {
        if (error.code === 10007) {
          await ChristmasRoleAssignment.deleteOne({ _id: current._id });
          return;
        }
        throw error;
      }

      if (member.roles.cache.has(current.roleId)) {
        const role = await guild.roles.fetch(current.roleId);
        if (!role || !role.editable) {
          throw new Error(`The bot cannot remove Christmas role ${current.roleId}`);
        }
        await member.roles.remove(role, 'Temporary Christmas role expired');
      }

      await ChristmasRoleAssignment.deleteOne({ _id: current._id });
    } catch (error) {
      console.error('[christmasroles] Role expiration failed; retrying in five minutes:', error);
      await scheduleExpiration(client, assignment, RETRY_DELAY_MS);
    }
  }, Math.max(0, Math.min(remaining, MAX_TIMEOUT_MS)));
}

async function restoreChristmasRoles(member, guild, roleIdsToRestore) {
  const currentChristmasRoleIds = member.roles.cache
    .filter(role => christmasRoleIds.has(role.id))
    .map(role => role.id);
  const toRemove = currentChristmasRoleIds
    .filter(roleId => !roleIdsToRestore.includes(roleId));
  const toAdd = roleIdsToRestore.filter(roleId => !currentChristmasRoleIds.includes(roleId));

  if (toRemove.length) {
    await member.roles.remove(toRemove, 'Rolling back a failed Christmas role update');
  }
  if (toAdd.length) {
    const roles = await Promise.all(toAdd.map(roleId => guild.roles.fetch(roleId)));
    await member.roles.add(roles, 'Rolling back a failed Christmas role update');
  }

}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('christmasroles')
    .setDescription('Post the Christmas role picker embed.')
    .setDefaultMemberPermissions(null),

  async execute(interaction) {
    if (!interaction.inGuild() || !hasAdminAccess(interaction)) {
      return interaction.reply({
        embeds: [buildNoticeEmbed('Christmas Roles', 'Only admins and designated staff can post this panel.', 0xED4245)],
        ephemeral: true,
      });
    }

    if (!interaction.channel?.isTextBased()) {
      return interaction.reply({
        embeds: [buildNoticeEmbed('Christmas Roles', 'Use this command in a text channel.', 0xED4245)],
        ephemeral: true,
      });
    }

    await interaction.deferReply({ ephemeral: true });
    try {
      await interaction.channel.send(buildPanel());
      await interaction.deleteReply().catch(error => {
        console.error('[christmasroles] Could not remove the private command acknowledgement:', error);
      });
    } catch (error) {
      console.error('[christmasroles] Could not post the role panel:', error);
      await interaction.editReply({
        embeds: [buildNoticeEmbed('Could not post panel', 'Check that I can send embeds and components in this channel.', 0xED4245)],
      });
    }
  },

  async handleSelection(interaction) {
    await interaction.deferReply({ ephemeral: true });
    const lockKey = `${interaction.guildId}:${interaction.user.id}`;
    if (selectionLocks.has(lockKey)) {
      return interaction.editReply({
        embeds: [buildNoticeEmbed('Role update in progress', 'Please wait for your current role change to finish.')],
      });
    }

    selectionLocks.add(lockKey);
    try {
      const roleId = interaction.values[0];
      const selectedRoleInfo = CHRISTMAS_ROLES.find(role => role.id === roleId);
      if (!selectedRoleInfo) {
        return interaction.editReply({
          embeds: [buildNoticeEmbed('Invalid role', 'Please use the Christmas role picker posted by staff.', 0xED4245)],
        });
      }

      if (Date.now() >= ROLE_EXPIRES_AT.getTime()) {
        return interaction.editReply({
          embeds: [buildNoticeEmbed('Role event ended', 'Christmas roles expired on January 1, 2027.', 0xED4245)],
        });
      }

      const guild = interaction.guild;
      const member = await guild.members.fetch(interaction.user.id);
      const selectedRole = await guild.roles.fetch(roleId);
      if (!selectedRole || !selectedRole.editable) {
        return interaction.editReply({
          embeds: [buildNoticeEmbed('Role unavailable', 'The bot cannot assign this role. Please contact an administrator.', 0xED4245)],
        });
      }

      const existingChristmasRoles = member.roles.cache
        .filter(role => christmasRoleIds.has(role.id));
      const unmanageableRoles = existingChristmasRoles.filter(role => !role.editable);
      if (unmanageableRoles.size) {
        return interaction.editReply({
          embeds: [buildNoticeEmbed('Role update blocked', 'The bot cannot replace one of your current Christmas roles. Please contact an administrator.', 0xED4245)],
        });
      }

      const previousRoleIds = existingChristmasRoles.map(role => role.id);
      const oldRoleIds = previousRoleIds.filter(id => id !== roleId);
      const hadSelectedRole = previousRoleIds.includes(roleId);
      if (!hadSelectedRole) {
        await member.roles.add(selectedRole, 'Member selected a Christmas role');
      }

      try {
        if (oldRoleIds.length) {
          await member.roles.remove(oldRoleIds, 'Replacing a Christmas role selection');
        }
      } catch (error) {
        if (!hadSelectedRole) {
          await member.roles.remove(selectedRole, 'Rolling back a failed Christmas role switch')
            .catch(rollbackError => console.error('[christmasroles] Could not roll back the selected role:', rollbackError));
        }
        throw error;
      }

      let assignment;
      try {
        assignment = await ChristmasRoleAssignment.findOneAndUpdate(
          { guildId: guild.id, userId: member.id },
          {
            $set: {
              roleId,
              expiresAt: ROLE_EXPIRES_AT,
            },
          },
          { new: true, upsert: true, setDefaultsOnInsert: true }
        );
      } catch (error) {
        try {
          await restoreChristmasRoles(member, guild, previousRoleIds);
        } catch (rollbackError) {
          console.error('[christmasroles] Could not restore roles after saving the expiration failed:', rollbackError);
        }
        throw error;
      }

      scheduleExpiration(interaction.client, assignment);
      return interaction.editReply({
        embeds: [buildNoticeEmbed(
          'Christmas role updated',
          `You now have <@&${roleId}>. Any other Christmas role was removed. This role expires on January 1, 2027.`
        )],
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      console.error('[christmasroles] Could not update the selected role:', error);
      return interaction.editReply({
        embeds: [buildNoticeEmbed('Could not update role', 'Please try again or ask an administrator to check the bot’s role permissions.', 0xED4245)],
      });
    } finally {
      selectionLocks.delete(lockKey);
    }
  },

  async resume(client) {
    const assignments = await ChristmasRoleAssignment.find({});
    for (const assignment of assignments) {
      scheduleExpiration(client, assignment);
    }
  },

  buildNoticeEmbed,
  SELECT_CUSTOM_ID,
};
