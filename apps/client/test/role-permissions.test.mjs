import assert from 'node:assert/strict';
import test from 'node:test';
import { rolePermissions } from '../src/features/plugins/role-permissions.ts';

const grants = (perms, legacy = {}) =>
  rolePermissions({ manage_server: false, manage_messages: false, perms, ...legacy })
    .filter((entry) => entry.granted)
    .map((entry) => entry.label);

test('role grants preserve empty roles, explicit flags and new permission keys', () => {
  assert.deepEqual(grants(null), []);
  assert.deepEqual(grants({ speak: true, manage_roles: false, future_grant: true }), [
    'Speak',
    'future grant',
  ]);
});

test('administrator and the two legacy role fields expand like the host', () => {
  assert.equal(grants({ administrator: true }).length, 33);
  const manager = grants(null, { manage_server: true });
  assert.equal(manager.length, 12);
  assert.ok(manager.includes('Manage Roles'));
  assert.ok(!manager.includes('Administrator'));
  assert.equal(grants(null, { manage_messages: true }).length, 5);
  assert.deepEqual(grants({ manage_messages: true }), ['Manage Messages']);
});
