// Rainbow Carousel
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Rainbow Carousel","shape":"cone","seconds":15,"base":"#000000","layers":[{"type":"rainbow","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{},"p":{"spread":1,"tilt":1,"speed":3,"rich":9}},{"type":"pulse","start":0,"end":1,"fade":0,"opacity":1,"blend":"multiply","colors":{"a":"#ffffff","b":"#707070"},"p":{"speed":3,"wave":1.5,"low":0}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
