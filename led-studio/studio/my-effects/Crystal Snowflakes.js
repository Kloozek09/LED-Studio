// Crystal Snowflakes
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Crystal Snowflakes","shape":"cone","seconds":18,"base":"#000000","layers":[{"type":"preset-crystal-snowflakes","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#f4faff","b":"#06164a"},"p":{"flakes":7,"size":5}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
