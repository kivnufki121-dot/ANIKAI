import {mountController} from './controller.js';
try {window.__anikaiData=await window.anikai?.load()} catch(e){console.warn('Хранилище недоступно',e)}
try {mountController()} catch(e){console.error(e);const msg=document.createElement('p');msg.textContent='Ошибка запуска интерфейса ANIKAI. Перезапустите приложение.';document.body.prepend(msg)}
