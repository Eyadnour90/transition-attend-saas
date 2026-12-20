// Same rules as lib/password-rules.ts (tests/password-rules.test.mjs keeps the two identical).
export function weakPassword(p:unknown){return typeof p!=='string'||p.length<10||!/[A-Z]/.test(p)||!/[a-z]/.test(p)||!/[0-9]/.test(p)||!/[^A-Za-z0-9\s]/.test(p)||new TextEncoder().encode(p).length>72}
