// Sleigh Bells
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Sleigh Bells","shape":"cone","seconds":12,"base":"#3a0008","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#5c0010","b":"#a00018"},"p":{}},{"type":"rings","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ffd76a"},"p":{"count":5,"thick":3,"way":0,"speed":5}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffd76a"},"p":{"amount":4,"sharp":8}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
