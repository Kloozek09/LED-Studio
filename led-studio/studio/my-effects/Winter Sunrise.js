// Winter Sunrise
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Winter Sunrise","shape":"cone","seconds":24,"base":"#000000","layers":[{"type":"preset-winter-sunrise","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#10106a","b":"#7a20c8","c":"#ff2a78","d":"#ff8a18","e":"#ffd860"},"p":{"spread":4,"ripple":4}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
