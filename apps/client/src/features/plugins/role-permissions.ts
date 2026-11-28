export interface RoleGrants {
  perms: Record<string, boolean> | null;
  manage_server: boolean;
  manage_messages: boolean;
}

const groups: Record<string, Record<string, string>> = {
  Server: {
    manage_channels: 'Manage Channels',
    manage_roles: 'Manage Roles',
    manage_emojis: 'Manage Emoji',
    manage_server: 'Manage Server',
    manage_webhooks: 'Manage Webhooks',
    manage_events: 'Manage Events',
    view_audit_log: 'View Audit Log',
    create_invite: 'Create Invite',
    change_nickname: 'Change Nickname',
    manage_nicknames: 'Manage Nicknames',
  },
  Membership: {
    kick_members: 'Kick Members',
    ban_members: 'Ban Members',
    timeout_members: 'Timeout Members',
  },
  'Text channels': {
    send_messages: 'Send Messages',
    embed_links: 'Embed Links',
    attach_files: 'Attach Files',
    send_voice_messages: 'Send Voice Messages',
    add_reactions: 'Add Reactions',
    use_external_emojis: 'Use External Emoji',
    create_polls: 'Create Polls',
    use_headings: 'Use Big Text',
    mention_everyone: 'Mention @everyone',
    manage_messages: 'Manage Messages',
    create_threads: 'Create Threads',
    send_in_threads: 'Send Messages in Threads',
    manage_threads: 'Manage Threads',
    read_history: 'Read Message History',
  },
  Voice: {
    connect: 'Connect',
    speak: 'Speak',
    use_activities: 'Start Activities',
    mute_members: 'Mute Members',
    move_members: 'Move Members',
  },
  Advanced: { administrator: 'Administrator' },
};

// Older roles carry these two grants in dedicated fields. Yapin expands each into a set of permissions.
const serverGrants = new Set([
  'manage_server',
  'manage_channels',
  'manage_roles',
  'manage_emojis',
  'kick_members',
  'ban_members',
  'timeout_members',
  'manage_nicknames',
  'manage_messages',
  'mention_everyone',
  'mute_members',
  'move_members',
]);
const messageGrants = new Set([
  'manage_messages',
  'timeout_members',
  'manage_nicknames',
  'mention_everyone',
  'mute_members',
]);

export function rolePermissions(role: RoleGrants) {
  const catalog = new Map(
    Object.entries(groups).flatMap(([group, entries]) =>
      Object.entries(entries).map(([key, label]) => [key, { group, label }] as const),
    ),
  );
  for (const key of Object.keys(role.perms ?? {})) {
    if (!catalog.has(key)) catalog.set(key, { group: 'Other', label: key.replaceAll('_', ' ') });
  }
  return [...catalog].map(([key, entry]) => ({
    key,
    ...entry,
    granted:
      role.perms?.administrator === true ||
      role.perms?.[key] === true ||
      (role.manage_server && serverGrants.has(key)) ||
      (role.manage_messages && messageGrants.has(key)),
  }));
}
