// Nebula
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Nebula","shape":"cone","seconds":30,"base":"#04010f","layers":[{"type":"mist","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#c43aff","b":"#5a1a9a"},"p":{"size":7,"amount":7,"speed":1}},{"type":"mist","start":0,"end":1,"fade":0.04,"opacity":0.7,"blend":"add","colors":{"a":"#2a8aff","b":"#0a2a8a"},"p":{"size":5,"amount":5,"speed":2}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"add","colors":{"a":"#ffffff","b":"#cfe0ff"},"p":{"amount":2,"speed":2,"sharp":7}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
