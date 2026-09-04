export const statSync = () => { throw new Error('Not implemented in browser') };
export const openSync = () => { throw new Error('Not implemented in browser') };
export const readSync = () => { throw new Error('Not implemented in browser') };
export const closeSync = () => { throw new Error('Not implemented in browser') };
export const existsSync = () => false;
export const readFileSync = () => { throw new Error('Not implemented in browser') };
export const writeFileSync = () => { throw new Error('Not implemented in browser') };
export default {
  statSync, openSync, readSync, closeSync, existsSync, readFileSync, writeFileSync
};
