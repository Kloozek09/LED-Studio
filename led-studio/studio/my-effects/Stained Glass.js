// Stained Glass
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Stained Glass","shape":"cone","seconds":20,"base":"#000000","layers":[{"type":"preset-stained-glass","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#d01020","b":"#1040d0","c":"#10a040","d":"#f0a010","e":"#8020c0","f":"#10a0b0"},"p":{"panes":38,"lead":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
