import markup from '../dist/business.html?raw';
import base from '../dist/style.css?raw';
import styles from '../dist/business.css?raw';
import {mountWorkspace} from '../dist/business.mjs';
import {browserWorkspace} from './browser-workspace.mjs';

// Keep the same shell and styles as /business without requesting files from a server.
export const businessPage=markup.replace(/<link rel="stylesheet"[^>]+>/g,'')
  .replace(/<script type="module"[^>]*><\/script>/,()=>'<style>'+base+'\n'+styles+'</style>');
const local=browserWorkspace(false);
export function openBusiness(document,judge){
  if(document?.querySelector('#worknav'))mountWorkspace(document,judge?browserWorkspace(true):local);
}
