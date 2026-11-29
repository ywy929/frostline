# 4. A command is confirmed by its effect

**Context.** A command can be refused, wait on a vendor, be sent and applied, or be sent and never applied. A fixed timeout in the browser cannot tell these apart, and "sent" is not "done".

**Decision.** The console shows sentrel's lifecycle (refused in sentrel's words, pending, sent), then watches the device's own reading:
- it says *confirmed* only when the device reports the commanded value after the command was made;
- after three reporting intervals (at least three minutes) without that, it says the device never showed the change;
- a server error says the outcome is unknown, until the device's command list settles it.

**Consequences.** Slow and silent devices are told apart from refusals, and an operator is never invited to send a second command blindly. The bulk job is the exception: it counts each attempt by sentrel's answer (sent or refused) so it can judge its stop rule quickly, and does not wait for each device's effect.
