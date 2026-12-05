// Electric Storm
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Electric Storm","shape":"cone","seconds":12,"base":"#02020a","layers":[{"type":"helix","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#6ab8ff","b":"#b06aff"},"p":{"turns":2,"width":3,"speed":7}},{"type":"chase","start":0,"end":1,"fade":0.04,"opacity":0.7,"blend":"add","colors":{"a":"#ffffff","b":"#000000"},"p":{"count":10,"fill":2,"speed":8,"clear":true}},{"type":"lightning","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#dfe8ff"},"p":{"strikes":4,"reach":8}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
