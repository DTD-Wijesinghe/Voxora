

export type UserRole = 'admin' | 'organizer' | 'attendee';

export interface AuthenticatedUser {
  userId: string;
  role: UserRole;
}

export type Permission =
  | 'manage_users'
  | 'manage_sessions'
  | 'view_sessions'
  | 'join_sessions'
  | 'upload_files'
  | 'download_files';

const rolePermissions: Record<UserRole, Permission[]> = {
  admin: [
    'manage_users',
    'manage_sessions',
    'view_sessions',
    'join_sessions',
    'upload_files',
    'download_files',
  ],

  organizer: [
    'manage_sessions',
    'view_sessions',
    'join_sessions',
    'upload_files',
    'download_files',
  ],

  attendee: [
    'view_sessions',
    'join_sessions',
    'download_files',
  ],
};

// Check whether a role has a particular permission
export function hasPermission(
  role: UserRole,
  permission: Permission,
): boolean {
  return rolePermissions[role].includes(permission);
}

// Check whether a user has the required role
export function hasRole(
  user: AuthenticatedUser,
  allowedRoles: UserRole[],
): boolean {
  return allowedRoles.includes(user.role);
}

// Check whether a user owns a session
export function isSessionOwner(
  userId: string,
  sessionOwnerId: string,
): boolean {
  return userId === sessionOwnerId;
}

// Check whether a user belongs to a session
export function isSessionParticipant(
  userId: string,
  participantUserIds: string[],
): boolean {
  return participantUserIds.includes(userId);
}

// Check session access permissions
export function canAccessSession(
  user: AuthenticatedUser,
  sessionOwnerId: string,
  participantUserIds: string[],
): boolean {
  if (user.role === 'admin') {
    return true;
  }

  if (isSessionOwner(user.userId, sessionOwnerId)) {
    return true;
  }

  return isSessionParticipant(user.userId, participantUserIds);
}