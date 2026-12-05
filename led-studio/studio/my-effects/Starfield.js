// Starfield
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Starfield","shape":"cone","seconds":24,"base":"#01020c","layers":[{"type":"plasma","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#04082e","b":"#1a1260"},"p":{"scale":2,"speed":1}},{"type":"confetti","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ffffff","b":"#cfe0ff","c":"#fff1c8","d":"#ffffff"},"p":{"amount":9,"speed":2,"sharp":4}},{"type":"comets","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#6a9cff"},"p":{"count":1,"path":0,"turns":1,"tail":5,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
