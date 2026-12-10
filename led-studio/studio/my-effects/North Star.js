// North Star
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"North Star","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-north-star","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ffffff","b":"#ffc040","c":"#040e38"},"p":{"pulses":3,"afterglow":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
