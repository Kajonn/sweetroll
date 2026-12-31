# W51 A throw is computed first and then shown

Status: Settled on 2026-12-31 while building P6.11. The owner can change it.

## Decision

- **Computed first.** The worker computes a whole throw when the server has
  prepared it, and the page then plays it. A usual throw takes 5 to 50 ms. In the
  current app the page asks the worker for every picture.
- **As large as their place allows.** The screen shows the part of the tray where the
  dice come to lie, with room around them. The current app always shows the whole
  tray, in which a d6 is about 9 pixels wide on a phone.
- **Nobody waits for dice they do not see.** Who hides the animation, prefers reduced
  motion or has the page in the background gets the result at once. At a table their
  device still computes the throw, so that the others see it fall. At home it is an
  ordinary roll, because nobody would see the dice.
- **Not longer than four seconds.** A throw that takes longer falls faster, on every
  screen. The dice then stay for a second and a half and take no taps.
- **The result waits for the dice**, also on the screens of the others: the message
  about a roll comes when its dice lie there. The result of the roll before goes when
  the next dice begin to fall.
- **50 dice at most** in one throw. More are rolled without dice that fall. The
  current app allows 100, but a throw of 100d20 did not come to rest within its time
  in 16 of 20 tries, and then it was an ordinary roll after a long wait.
- **Loaded when they are needed.** The physics (855 KB) and the models (197 KB) load
  two seconds after a sheet is there, only for who sees dice, and are not kept for
  use without a connection, because a roll needs one.

## Why

The way dice fall is part of the rules contract between the devices of a table, so
it stays as it is: the same version of the same physics package, and the same models,
tray and numbers. Eight throws with the digests that the current app computed prove
it, in unit tests and in the browser. Everything around it only decides who sees
what, and when.

## Consequences

- A thrower sees their dice for about two seconds before the server knows the roll.
  When someone else changes the character in that time, the roll is refused as any
  command on an older character is, and the person decides whether to roll again.
- "Latest rolls" of the others shows a roll as soon as it is saved. When the thrower
  hides the animation, that is before the dice lie on the screens of the others.
- `maxItems` of a throw in the API is 50, and `sides` names the six dice that have a
  model.
