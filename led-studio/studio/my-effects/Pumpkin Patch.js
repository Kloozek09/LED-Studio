// Pumpkin Patch
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Pumpkin Patch","shape":"cone","seconds":16,"base":"#12041a","layers":[{"type":"zigzag","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff7a00","b":"#2a0a3a"},"p":{"count":4,"teeth":7,"depth":7,"speed":2}},{"type":"lightning","start":0,"end":1,"fade":0.04,"opacity":0.6,"blend":"add","colors":{"a":"#b46aff"},"p":{"strikes":2,"reach":5}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffb000","b":"#ffe08a"},"p":{"amount":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
