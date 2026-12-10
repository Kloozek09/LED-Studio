// Candy Cane
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Candy Cane","shape":"cone","seconds":12,"base":"#000000","layers":[{"type":"stripes","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#fff4ec","b":"#ff0014"},"p":{"count":4,"twist":1,"soft":2.2,"speed":4,"dir":0,"clear":false}},{"type":"bands","start":0,"end":1,"fade":0,"opacity":1,"blend":"multiply","colors":{"a":"#fafafa","b":"#a8a8a8"},"p":{"count":2,"way":0,"soft":10,"speed":2,"dir":0,"clear":false}},{"type":"sparkle","start":0,"end":1,"fade":0,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffffff"},"p":{"amount":1.3,"speed":3.3,"sharp":7.5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
