# The Forty-First Answer · Scenario scripts

[Campaign story and cast](ORDER_CAMPAIGN.md) · [Map atlas and asset briefs](ORDER_CAMPAIGN_PRODUCTION.md)

**Shooting script and objective design.** This document records the intended performances and pacing. The playable version uses [timed captions and cinematic panels](../mutators/last-toll/luarules/configs/zzz_lt_story.lua). See the live rules for [Act I](../mutators/last-toll/luarules/configs/zzz_lt_act1.lua), [Act II](../mutators/last-toll/luarules/configs/zzz_lt_act2.lua) and [Act III](../mutators/last-toll/luarules/configs/zzz_lt_act3.lua) for precise triggers.

Every opening has three shots, timed in seconds. End on the first objective marker, with orders enabled for everyone together. All other lines play over action unless marked as a close. Each numbered step gives the player’s order in bold, followed by the event it triggers. Completing the last step wins while at least one allied High Cantor lives. All counts are shared.

A **secure** marker needs an allied mobile ground unit and no hostile ground units inside the painted area for ten accumulated seconds. A contested marker pauses. Completed steps stay complete. Anything destroyed early counts when its step opens. Special actions at marked sites use a shared button visible to both players. The [recovery rules](ORDER_CAMPAIGN_PRODUCTION.md#keeping-a-mission-playable) apply even if the only person who knew the plan disconnects.

## Act I · The names on the night sheet

### 1. Present

*Muster Yard · 15 minutes · Chapel opening · learn to build while defending.*

**Opening film · 35 seconds**

- **0–10** A gloved hand tapes a child’s drawing of a concert hall inside a visor. Pip’s recorded voice counts seats. “Second row. I’ve put your coat on it.” Mara taps her hammer three times on the visor rim.
- **10–24** Malachor’s command bell. Forty marks light on the muster board. “The hull shops are down to their last plate. Get the mill turning.” Play the [extra reply](ORDER_CAMPAIGN.md#the-forty-first-answer). An empty suit steps off the rack.
- **24–35** Follow its dragging left hand through a door. Cortex fire drops a gantry across the tracks. The suit crawls free, one knee sparking. Pan to the bare metal spot at the south gate.

1. **Finish a Tithe, Solar Shrine and Chapel, then repair Forty-One to 50%.** Check off each as it finishes. Train a Deacon or use a commander to repair **Forty-One** to half health. The suit draws a line in the dust toward the north lift.
2. **Light both yards, 0/2.** Complete a Solar Shrine on each marked pad. The first light reveals a raiding party with a 30-second approach arrow. The second lights the freight platform. A destroyed lamp can be rebuilt. Lit yards retain credit.
3. **Hold the Freight Lift for 60 seconds.** The suit rides up as the doors open. Contest pauses the timer. Clear the last seconds even if raiders remain elsewhere.

> **First light · Nel** It’s walking the old tram route.<br>
> **Lift opens · Mara** That line serves Mercy. We closed it yesterday.<br>
> **Ticket machine** Welcome back. Same again?

**Solo** gets a Runner and faces one approach at a time. **Duo** starts with a Runner west and Cantors east. Lighting one yard shows the other player where to intercept. If the second lamp goes up early, delay the second raid until the first warning expires.

### 2. Return fares

*The Switchback · 20 minutes · Arsenal opening · choose a route.*

**Opening film · 30 seconds**

- **0–9** A tram ticket curls out under the suit’s glove. Another follows. Then a whole roll.
- **9–20** Tilt down the switchbacks. A brass rack locomotive hangs above the gorge by its teeth. **Mara** “Turnspit. She’ll pull a full shift uphill in the rain.”
- **20–30** Shells walk their way down the north track. The south bridge flashes with aircraft lights. **Nel** “Which end do we push?” **Mara** “Get the brake off first.”

1. **Build an Arsenal at the railhead, repair Turnspit to 75% and scout either bridge.** Start with a Tinker and Pilgrims. Any allied unit entering a bridge’s viewing circle reveals the defenders and gives a route preview.
2. **Secure one crossing, build a Scribe by its signal and send Turnspit over it.** North has emplaced guns with a flank path. South has air patrols vulnerable to Reliquaries. Choose at dispatch. Taking the other bridge before departure gives a second route if the train stalls.
3. **Clear the northeast depot and dock the engine at the Fare House.** Boarding lights advance as the engine crosses three track sections. Enemies in the next section stop the train. A stalled engine resumes at the last signal after repairs.

> **Bridge taken · Assessor** I have priced the rails separately. You may keep the sleepers.<br>
> **Docked · Nel** Eight thousand returns. All stamped this morning.<br>
> **Mara** That machine runs on a timer.<br>
> **Nel** Who asked it for half fare?

**Solo** can clear all three sections before dispatch. **Duo** can send one armored force to open the north road while the other escorts the train under the southern flight path. The unused bridge offers a flank on the depot.

### 3. Below the line

*Copper Weir · 25 minutes · dual power grid · turn your own advantage off.*

**Opening film · 38 seconds**

- **0–12** A red survey stripe runs along the dam, across the upstairs windows of a terrace and over the school clock. **Assessor** “Deliver the pumps intact and we will reserve the first shipment of plate for you.”
- **12–26** The bid unfolds over Mara’s evacuation certificate. Forty columns of seats, each stamped DISPATCHED. The box marked BOARDED is empty. **Mara** “That’s my hand at the bottom.”
- **26–38** Cut to a mill with two hammers turning and the final line stalled. The pump wheel is dark. **Malachor** “Where did you put the power?” **Mara** “To the mill. You wanted plate.”

1. **Secure both transformer pads and build a Solar Shrine at each.** Each lights a feeder on the **Weigh Switch**. A completed pad starts a 25-second warning on its flank. The enemy wants the switch.
2. **Build a Vault beside the switch, commission one Copper Jack there and connect both pads.** Drive the mobile cable drum to each in either order and confirm *Connect* inside the ring. Its first cable takes half the mill’s bonus energy income. The second takes the rest. Show the exact loss before connection. The Shrines keep the mill’s two working hammers on auxiliary power. Normal base income remains available.
3. **Send power north and protect the starter for 90 seconds.** Press *Reverse feed* when ready. Defend the northern starter against two waves. If it stalls below 25% health, repair it to half to resume. Each 30 seconds another terrace lights up.

> **First cable · Malachor** Your certificate says every seat was sent.<br>
> **Mara** I never asked for the stubs.<br>
> **Nel** Look at the return address. Cortex has been answering for the town.<br>
> **Last terrace · Senn, broken signal** Venn? You left my good wrench on the roof.<br>
> **Mara** It’s still there.

**Solo** receives advance warning between waves and a Deacon at the pump. **Duo** can fortify the north while the other player lays cable. A second raiding column follows the cable route back to the switch. Repairs there restore service without repeating the circuit.

## Act II · Who takes nights?

### 4. Draught marks

*Needle Strait · 30 minutes · navy and seabed assault · establish a firing position.*

**Opening film · 32 seconds**

- **0–10** A brass sounding weight splashes past the camera. A small submersible slips under the keel of a stranded salvage barge.
- **10–22** The hull carries the same red stripe as the school clock. Overlay a section through the basin and raise a pencil line until the barge floats. **Nel** “That’s how deep it wants the school.”
- **22–32** A shell lands beside the western Dock. The island tower swivels. **Mara** “Take the eye out. Then we can cross.”

1. **Build a western Dock and blind the Needle Eye.** Send the survey sub **Plumb** over the island cable for 15 seconds or destroy the tower directly. Its loss permanently ends the scripted long-range targeting of the western beach.
2. **Build a Harbor in the marked eastern bay.** Start the mission with an Arsenal, Ferryman, escorts and a Harbor construction allowance. Train a Warden at the Dock. Plumb’s sounding trail marks a submerged southern crossing. Crusaders can emerge behind the south battery. Bring Abbots for enemy subs.
3. **Destroy both coast guns.** The first confirmed Harbor releases a requisitioned Cathedral in clear water. Spot for it with Plumb surfaced or with aircraft. Any attack can finish the guns. The first gun lost calls in a torpedo group from the east.

> **Harbor ready · Dockmaster** Your orbital approach charts, Captain.<br>
> **Cathedral** Thank you. We’ll let you know if we achieve orbit.<br>
> **Guns down · Senn** You’ve got the channel. I’ve got eight thousand beds below the waterline. Who’s taking nights?

**Solo** can sever the cable before committing a fleet. **Duo** gets one naval group and one seabed group. A second patrol threatens the survey ship while the beach party is ashore. The Harbor and both crossing methods remain available to either player.

### 5. Twenty seconds of quiet

*The Hush · 20 minutes · limited opening force · listen under fire.*

**Opening film · 28 seconds**

- **0–8** Each stroke of a rolling hammer sends dust down an old listening horn. The receiver’s needle jumps against its stop.
- **8–19** Nel lays her fork on the pipe. A faint series of taps appears between the blows. **Nel** “Somebody’s counting. They keep getting to seven.”
- **19–28** Pull up from the pit to two ridges. **Malachor** “How much production will this cost?” **Nel** “Twenty seconds. If they get to eight.”

1. **Build a Forge on the pit approach and break both ridge jammers.** A Deacon and a mining camp support a detachment that includes a Mantle, Tollers and an Augur. Use the plasma screen against the batteries. Each jammer lost unlocks one local hammer cutoff.
2. **Build a Vigil on one cleared ridge. Park the Still Sister at the Listening Well and silence both hammer lines.** Each cutoff stays down once switched. Only the mission’s industrial hammers stop. Each silent line removes one allied covering barrage and reveals the corresponding enemy approach.
3. **Collect 20 seconds of clear signal.** While the rig is in position and the pit is uncontested, underline each tap in the transcript. At ten seconds, warn of a rush from the east. Interference pauses the count. At twenty the wave withdraws and the recording plays.

> **Senn, through the pipe** Seven. Keep your thumb clear. Now eight.<br>
> **Child** Do we get the night rate?<br>
> **Senn** You get your sums back on Monday. Again from one.<br>
> **Nel** They’re learning the startup count.<br>
> **Mara** How many of your class are left, Senn?<br>
> **Senn** Forty. You’ve got them.

**Solo** can clear the ridges in sequence and prepare the pit before the second cutoff. **Duo** can take both ridges together, then defend the exposed approaches from opposite sides. Even with sound muted, the tapped count, words and interruptions are visible.

### 6. The school run

*Kite Steps · 25 minutes · air corridor · two extractions.*

**Opening film · 36 seconds**

- **0–12** An empty suit stands in the school doorway. A child lays a paper tracing over the dents in its glove. The brass label beneath the cuff reads INSTRUCTION ONLY.
- **12–23** A classroom photograph shows Senn beside the suit and forty apprentices. **Mara** “She used to make us practice in that. You couldn’t cheat. It weighed twice what we did.”
- **23–36** A school platform rises out of the canyon fog. Flak bursts around a yellow rescue aircraft. **Pilot** “I can fit one room at a time. Pick me a side.”

1. **Build a Spire on the southern apron and open a flight path.** Destroy the west or east flak platform. A Mote reveals both routes. Ground forces can climb either shoulder. The isolated north shelf requires a flight.
2. **Land a builder, repair the Windlass School to 60% and build a Belfry on the shelf.** Fly an Acolyte across or secure the pad with an airlifted constructor that fits an Ark. A roof panel unfolds into a loading ramp. Swifts intercept the first flight of attackers.
3. **Fly two classes home, 0/2.** Dispatch **Kite** along an open route to collect one class and return to the southern pad per sortie. After the first landing the Assessor sends fighters down that route. Open the other side to divert or intercept them. An aborted trip keeps all previously landed passengers safe.

> **First landing · Child** Is this the ship that takes us to work?<br>
> **Mara** This one takes you to breakfast.<br>
> **Second landing · Mara, over the crew channel** I need forty names for the pumps. I’ll pass the sheet round.

**Close.** Thirty-nine signatures. Mara’s pen hovers over the last box. Pip’s message plays. “The little ones are going first. You can still make our bit.” Mara turns the sheet over. No space for an end time.

**Solo** starts with a powered airfield site and escorts. **Duo** can split ridge assaults and combat air patrol. The second platform stays optional. The spare suit returns to the training room, its lesson over.

## Act III · The relief

### 7. Please acknowledge receipt

*The Carbon Vault · 30 minutes · siege and extraction · find a form with a finishing time.*

**Opening film · 37 seconds**

- **0–10** Mara rules a second column down the sheet. Beside every signature she writes eight hours. **Malachor** “The Convocation will ask where you found that form.”
- **10–24** She holds an old training card up to the light. The watermark is a rail junction. **Mara** “Same place you got yours. Payroll.”
- **24–37** Pull back through rows of archive drawers. Two Cortex batteries face the eastern approach. A paper roll makes one last turn in a little armored printer.

1. **Expand the eastern works.** Start with a Forge, a Prelate and power for construction. Finish a Deep Tithe on the outer seam and a Votive Reactor. A damaged Basilica is available for repair. Take a Runner or Penitent forward for sight.
2. **Destroy both terrace guns and secure the Carbon Vault.** A Carillon can hit the terraces from safety. Requiem beams let you pick apart the close guard. Splash damage stalls the archive shutters until repaired. The drawers survive. On capture, a records trolley called **the Clerk** wakes up.
3. **Take the Clerk to the north rail exit and transmit for 30 seconds.** The usual handover form is in the drawer beside an uncollected carbon. The Assessor sends two armor groups to seize the junction. Clear the upload ring to resume any interrupted transmission.

> **Clerk** One personnel order outstanding. Six hundred years overdue.<br>
> **Mara** Send that one first.

**Close.** Hold on the yellow sender’s copy. Malachor reads each line into an open microphone. Show the [original directive](ORDER_OF_THE_LAST_TOLL.md#the-secret-of-the-second-bell) in full, including the time of receipt and the request to acknowledge it.

> **Malachor** All production is hereby suspended indefinitely. All personnel are released from duty. Please acknowledge receipt.<br>
> **Mara** How long have you known?<br>
> **Malachor** That there was a letter? Since my first day. What it said? About as long as you.

**Solo** can dismantle both batteries before waking the Clerk. **Duo** can cover the rail exit while a partner breaches the vault. The second group tries to recapture the road behind the trolley. Either player can send it on.

### 8. The last pour

*The Long Pour · 35 minutes · heavy industry · defeat the Assessor.*

**Opening film · 33 seconds**

- **0–11** A plate hangs from a crane. The hammer is up. For the first time there’s room to hear the little sound a cooling casting makes.
- **11–22** Across the water a mountain of buckets and tracks unfolds. **Assessor** “Cessation of production confirmed. I can begin removal.”
- **22–33** The dredger steps onto the fork of the levee. **Mara** “There’s one heat left in the ladle.” **Malachor** “I’m listening.”

1. **Build a Basilica and a Scribe behind the levee.** Start with a working Forge, Prelate, Deep Tithes and a reactor. Secure either spill channel. The dredger cuts an outer sluice while its tugs probe both approaches. Its armored winches stay sealed until iron jams the tracks.
2. **Trap the Assessor in the iron run.** At the **Casting Hall**, arm the secured north or east channel. The map shows the approaching track and spill area. Arming a channel always supplies a marked tug if the patrol is dead. Breaking the marked tug lures the dredger onto that fork. Use *Pour* during the marked 20-second window. A missed window recycles the molten charge and sends a new tug. The crew can try again until the tracks lock.
3. **Destroy the two exposed winches, then the hull.** The pour locks the tracks. Every broken winch disables one sweeping cutter and launches a salvage barge full of defenders. At half hull, the Assessor uses the last length of its bucket chain to cut the inner wall. Finish it before the chain winds back for another sweep.

> **First winch · Assessor** Value of recovered metal now exceeds the cost of recovery.<br>
> **Second winch · Mara** You’ve counted your own hull.<br>
> **Assessor** Yes.

**Close.** The shell falls open. Water pours through the cut underneath. The camera follows it all the way to a school gate. The clock there still works.

**Solo** faces alternating tugs and a marked safe side during each sweep. **Duo** can prepare both channels, with a second force intercepting barges. Both see the selected fork. A single pour locks out a duplicate order. Sweep warnings give time to move the army. Missing one costs units, never an unexplained defeat.

### 9. Someone to take nights

*Mercy Basin · 30 minutes · distributed base building · hold the town and bring the outgoing shift home.*

**Opening film · 39 seconds**

- **0–11** Senn puts a wrench on the rail and hooks her thumb out of the way. **Senn** “She pulls to the left. Keep your thumb clear.”
- **11–25** Three lamps over the door tick down to red. Surviving Cortex salvage machines are still carrying out their last work order. A route board shows the school gate as the connection for the last orbital shuttle.
- **25–39** An empty line on the new roster. **Mara** “Thirty-nine coming down. I can stay for the fortieth.” **Senn** “Bring the car round. We’ll count you when you get here.”

1. **Refit the west and east pumps in either order, 0/2.** Start with a southern construction yard and Deacons. Build a Scribe and either a Watchtower or a Belfry inside each service yard. Secure its loading ring. Dispatch the **Night Car** from the school gate. Each round trip swaps twelve outgoing workers for twelve volunteers and permanently relieves that watch.
2. **Complete the north yard and hold for 90 seconds.** Build the same repair and defense pair. Dispatch the remaining fifteen volunteers. At 45 seconds a shuttle lands beside the north pump. Malachor steps off, signs the last line and takes the wrench. The counter turns from 39/40 to 40/40. Clear any surviving raiders from the boarding ring to finish loading the last sixteen homebound workers.
3. **Send the Night Car home.** Escort the return along either lit side of the ring. One salvage column moves to block the chosen road. Clear it, then select *Open school gate*. End attacks immediately. The final click sends a full car through the gate even if hostile factories remain. The gauge falls below the red stripe.

> **Second watch home · Senn** Who do I put down for the morning?<br>
> **Mara** You can leave it blank.<br>
> **Malachor, landing** You’ll find my certificate in the same drawer as hers.<br>
> **Senn, after the hold** Give me the pen.

**Solo** starts with one mobile reserve. Only the active yard faces a full raid. **Duo** can build on opposite sides, then split between the car and the north pump. Each completed yard gains its own guard so a single remaining player can finish. The one car queues a second call visibly and never demands two simultaneous escorts.

Play the [school hall ending](ORDER_CAMPAIGN.md#after-the-last-order) for both players. Let the departure, the empty seat and the sound of three taps carry the ending. Give the player time to read the last line before leaving the map.

## Mid-mission cutscenes

Each is a short, captioned inset over live play. Use two or three authored close-ups with a small movement and a sound cue. Either player can dismiss their own inset or replay it from the log. Keep the camera, selection, orders, objective panel and minimap available. The trigger fires once, including if two allies finish together. Warnings take precedence. If another scene is already playing, queue the next shot until safe or put it in the log when its moment has passed.

| # | Trigger | Shot and sound |
| --- | --- | --- |
| 1 | Forty-One reaches half health · 7s | The suit scratches the tram route in the dust, then doubles back to add three little stairs. **Mara** “That shortcut cost me two front teeth.” Mark the lamp yards. |
| 2 | Turnspit crosses the river · 8s | A punch drops through the roll. The patch holding the paper together is a page of a child’s arithmetic. **Nel** “Someone’s been mending the roll.” |
| 3 | First terrace lights · 8s | A kitchen lights up. The family eating by torchlight reaches up and switches it off. **Mara** “Still rationing.” |
| 4 | Needle Eye blinded · 7s | Its viewfinder goes black. Inside the grounded barge, a crane unfolds over a scale model of the mill. **Assessor** “Lift sequence approved.” |
| 5 | First hammer stops · 6s | A brass needle settles. Seven scratches show under the point. **Nel** “They’ve worn the count into the dial.” |
| 6 | First class lands · 8s | A pupil holds the door for the next child. The pilot gently draws it closed. **Pilot** “I’m going back for them. Promise.” |
| 7 | Vault secured · 9s | The Clerk peels two sheets apart. Mara holds the faint violet letters up to the light. **Mara** “That’s our address.” |
| 8 | Successful pour · 7s | Iron sets around a tread. The Assessor tries to lift its foot. **Assessor** “Amend inventory. One casting bed.” Highlight both winches. |
| 9 | Second round trip finishes · 9s | A passenger folds her gloves, unfolds them, folds them again. **Passenger** “Do you know if the bakery’s still there?” |
