# W52 A change asks only when it would overwrite someone else's

Status: Settled on 2026-12-31 while building P6.12. The owner can change it.

## Decision

The server refuses a command on an older revision of the character, whatever was
changed since. The device then reads the character and compares what the command
could overwrite with what the person saw:

- **Still the same:** the command is sent again by itself, on the new revision and
  with a new key. Something new on the sheet, such as an item, overwrites nothing
  and is sent again too.
- **Changed as well:** the person decides, as before.
- **A roll or a push:** the person decides. Nothing was rolled yet, and the sheet that
  it would be made on is not the one they saw.

What is compared is the value of an attribute, the current and highest value of a
resource, and the name, quantity and values of an item. What the rules work out from
others does not count.

## Why

Before this, and in the current app, any change by anyone stopped the queue. In the
journey of one GM and three players, a player who set an attribute and at once
brought the character into a campaign was asked: "You set Will to 4. It was 0 then.
It is 0 now." There is one sensible answer to that. The design asks for a conflict
where two people change the same field at once (design Section 4.2), and that is
what is left.

## Consequences

- Nothing of someone else is overwritten without a question, and nothing is done
  twice: a refused command did nothing, and the second try starts from a new read.
- Another refusal, such as an item that a GM changed since, still asks. It says what
  the server said.
- Commands that an older version of the app left on a device have no record of what
  was seen, and ask.
