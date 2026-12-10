// Holly Rise
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Holly Rise","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-holly-rise","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#e00018","b":"#00a030","c":"#ffc040"},"p":{"bands":3,"wave":4}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
