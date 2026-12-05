// Rainbow Rings
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Rainbow Rings","shape":"cone","seconds":12,"base":"#000000","layers":[{"type":"rainbow","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{},"p":{"spread":1,"tilt":1,"speed":3}},{"type":"rings","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"add","colors":{"a":"#ffffff"},"p":{"count":4,"thick":2,"way":0,"speed":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
