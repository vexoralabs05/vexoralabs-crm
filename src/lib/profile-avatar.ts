// Photo paths are database settings keyed by verified account ID; never infer identity from an email.
export const PROFILE_AVATARS_KEY='profile_avatars_v1'
export function profileAvatar(value:unknown,id:string):string|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null
 const path=(value as Record<string,unknown>)[id]
 return typeof path==='string'&&/^\/profile-photo-[0-9]{2}\.jpg$/.test(path)?path:null
}
