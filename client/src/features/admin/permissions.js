export function can(user, permission) {return Boolean(user?.permissions?.includes('*') || user?.permissions?.includes(permission));}
export const TAB_PERMISSIONS = {
 overview:'overview.read',finance:'finance.read',visitors:'visitors.read',riders:'participants.read',
 volunteers:'volunteers.read',delegations:'delegations.read',partners:'partners.read',vendors:'vendors.read',
 community:'community.read',gallery:'gallery.read',members:'members.read',offers:'offers.read',settings:'settings.read',access:'accounts.manage',
};
export function canOpenTab(user,tab) {return Boolean(TAB_PERMISSIONS[tab] && can(user,TAB_PERMISSIONS[tab]));}
