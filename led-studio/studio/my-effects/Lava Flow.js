// Lava Flow
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Lava Flow","shape":"cone","seconds":26,"base":"#120000","layers":[{"type":"silk","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#5a0000","b":"#e02a00","c":"#ffc21a"},"p":{"folds":3,"speed":2,"sheen":8}},{"type":"glows","start":0,"end":1,"fade":0.04,"opacity":0.5,"blend":"add","colors":{"a":"#ff8a00","b":"#ffd21a"},"p":{"count":5,"size":5,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
