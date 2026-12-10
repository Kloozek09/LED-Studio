// Gift Wrap
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Gift Wrap","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-gift-wrap","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#d80018","b":"#ffc238"},"p":{"ribbons":4,"shimmer":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
