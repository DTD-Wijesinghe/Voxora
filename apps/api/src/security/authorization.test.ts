import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  hasPermission,
  hasRole,
  isSessionOwner,
  isSessionParticipant,
  canAccessSession,
} from './authorization.js';

describe('Role permissions', () => {
  it('allows admins to manage users', () => {
    assert.equal(hasPermission('admin', 'manage_users'), true);
  });

  it('allows organizers to manage sessions', () => {
    assert.equal(hasPermission('organizer', 'manage_sessions'), true);
  });

  it('prevents attendees from managing sessions', () => {
    assert.equal(hasPermission('attendee', 'manage_sessions'), false);
  });

  it('allows attendees to view sessions', () => {
    assert.equal(hasPermission('attendee', 'view_sessions'), true);
  });

  it('prevents attendees from uploading files', () => {
    assert.equal(hasPermission('attendee', 'upload_files'), false);
  });

  it('allows attendees to download files', () => {
    assert.equal(hasPermission('attendee', 'download_files'), true);
  });
});

describe('Role checking', () => {
  it('accepts an allowed role', () => {
    assert.equal(
      hasRole(
        { userId: 'user-1', role: 'admin' },
        ['admin'],
      ),
      true,
    );
  });

  it('rejects a role that is not allowed', () => {
    assert.equal(
      hasRole(
        { userId: 'user-2', role: 'attendee' },
        ['admin', 'organizer'],
      ),
      false,
    );
  });
});

describe('Session ownership', () => {
  it('recognises the session owner', () => {
    assert.equal(
      isSessionOwner('user-1', 'user-1'),
      true,
    );
  });

  it('rejects a different user as owner', () => {
    assert.equal(
      isSessionOwner('user-2', 'user-1'),
      false,
    );
  });
});

describe('Session participation', () => {
  it('recognises a session participant', () => {
    assert.equal(
      isSessionParticipant('user-2', ['user-1', 'user-2']),
      true,
    );
  });

  it('rejects a user who has not joined', () => {
    assert.equal(
      isSessionParticipant('user-3', ['user-1', 'user-2']),
      false,
    );
  });
});

describe('Session access', () => {
  const ownerId = 'user-1';
  const participants = ['user-2', 'user-3'];

  it('allows an admin to access a session', () => {
    assert.equal(
      canAccessSession(
        { userId: 'admin-1', role: 'admin' },
        ownerId,
        participants,
      ),
      true,
    );
  });

  it('allows the organizer to access their session', () => {
    assert.equal(
      canAccessSession(
        { userId: ownerId, role: 'organizer' },
        ownerId,
        participants,
      ),
      true,
    );
  });

  it('allows an attendee to access a joined session', () => {
    assert.equal(
      canAccessSession(
        { userId: 'user-2', role: 'attendee' },
        ownerId,
        participants,
      ),
      true,
    );
  });

  it('rejects an unrelated user', () => {
    assert.equal(
      canAccessSession(
        { userId: 'user-4', role: 'attendee' },
        ownerId,
        participants,
      ),
      false,
    );
  });
});