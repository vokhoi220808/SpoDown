export const ROLES = Object.freeze({
  GUEST: 'guest',
  USER: 'user',
  MODERATOR: 'moderator',
  ADMIN: 'admin',
  OWNER: 'owner',
});

export const ROLE_RANK = Object.freeze({
  guest: 0,
  user: 1,
  moderator: 2,
  admin: 3,
  owner: 4,
});

export function hasMinimumRole(actualRole, requiredRole) {
  const actualRank = ROLE_RANK[actualRole] ?? -1;
  const requiredRank = ROLE_RANK[requiredRole] ?? 999;
  return actualRank >= requiredRank;
}
