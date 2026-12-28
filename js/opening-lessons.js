// The opening lessons: a small set of openings, each with a main line, a few
// variations and a trap or two, and a reason in plain words for every move.
//
// A line is written like a game with comments: "1. e4 {why} e5 {why} 2. Nf3 …".
//   - The side in `side` is the learner's. Each of its moves needs a reason,
//     unless another line of the same opening already gives one for the same
//     move in the same position.
//   - A "?" after a move marks a mistake by the other side (a trap they walk into).
//   - A line ends with the learner's move.
// `band` is the rating band it is suggested from: 0 under 800, 1 from 800, 2 from 1200
// (see BANDS in js/study.js). A line's band can be higher than its opening's.
// `slot` is the job it does: 'w' an opening as White, 'e4' an answer to the
// king's pawn, 'd4' an answer to the queen's pawn.
//
// scripts/check_lessons.mjs checks every line: the moves are legal, the reasons
// are there, and the engine agrees the learner's moves are sound.

export const PRINCIPLES = [
  ['Take the center', 'Start with a pawn to the middle. Pieces in the middle reach both sides of the board.'],
  ['Bring your pieces out', 'Knights and bishops first, each one once. A piece still at home isn’t playing.'],
  ['Castle early', 'It tucks the king away and brings a rook into the game. Aim to castle in the first ten moves.'],
  ['Don’t give things away', 'Before every move, look at what their last move attacks.'],
];

export const OPENINGS = [
  // ------------------------------------------------------------------ under 800
  {
    id: 'italian', name: 'Italian Game', side: 'w', slot: 'w', band: 0,
    idea: 'A pawn in the center, the knight and bishop out, then castle. Your bishop aims at f7, the weakest square in Black’s camp. It follows every opening principle, which is why it is the first opening most coaches teach.',
    lines: [
      {
        id: 'italian-main', name: 'Main line: the quiet Italian', kind: 'main', band: 0,
        pgn: `1. e4 {Take the center with a pawn. It also opens the way for your bishop and queen.}
          e5 {Black takes a share of the center too.}
          2. Nf3 {Bring a knight out and attack the pawn on e5 at the same time.}
          Nc6 {Black protects the pawn.}
          3. Bc4 {The Italian bishop. From c4 it aims at f7, which only Black’s king protects.}
          Bc5 {Black copies you.}
          4. c3 {A small move with a plan: it gets ready to push the pawn to d4 later, and gives your bishop a way back.}
          Nf6 {Black attacks your e4 pawn.}
          5. d3 {Protect the pawn the simple way. This also lets your other bishop out.}
          d6
          6. O-O {Castle. Your king is safe and your rook is in the game. You have done everything an opening should do.}`,
      },
      {
        id: 'italian-two-knights', name: 'If they bring the knight out first', kind: 'variation', band: 0,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bc4
          Nf6 {Black attacks your e4 pawn straight away, instead of bringing the bishop out.}
          4. d3 {Protect the pawn and keep it calm. You are heading for the same setup as the main line.}
          Bc5
          5. c3 {The same small move as before: ready for d4 later, and a way back for the bishop.}
          d6
          6. O-O {Castle. Same setup, different order.}`,
      },
      {
        id: 'italian-h6', name: 'If they waste a move on h6', kind: 'variation', band: 0,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bc4
          h6 {A common move from players afraid of a knight coming to g5. It doesn’t bring a piece out.}
          4. d4 {They spent a move doing nothing, so open the center while you are ahead in pieces.}
          exd4
          5. Nxd4 {Take the pawn back. Your pieces are out and aimed at the middle, and theirs are still at home.}`,
      },
      {
        id: 'italian-shilling', name: 'Trap: the knight that begs to be ignored', kind: 'trap', band: 0,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bc4
          Nd4 {A trap. The e5 pawn looks free, but if your knight takes it, their queen comes to g5 and attacks your knight and your g2 pawn at once.}
          4. Nxd4 {Don’t take the pawn. Take the knight that moved twice.}
          exd4
          5. O-O {Castle. Their trap is gone and they have a clumsy pawn on d4. Next you can attack it with c3.}`,
      },
      {
        id: 'italian-center', name: 'The center attack', kind: 'variation', band: 1,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6
          5. d4 {The sharper choice: use the c3 pawn’s help and hit the center now. It attacks their bishop and their e5 pawn.}
          exd4
          6. cxd4 {Take back with the pawn. Now you have two pawns side by side in the center, and their bishop is attacked.}
          Bb4+ {Their bishop gets away with a check.}
          7. Bd2 {Block the check with a piece, and offer a trade of bishops.}
          Bxd2+
          8. Nbxd2 {Take back with the queen’s knight, so it comes out and protects the e4 pawn.}`,
      },
      {
        id: 'italian-fried-liver', name: 'Trap: the Fried Liver attack', kind: 'trap', band: 1,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6
          4. Ng5 {The attacking choice. Knight and bishop both aim at f7, and Black has only one good way to defend.}
          d5 {The right start: Black blocks your bishop with a pawn.}
          5. exd5 {Take the pawn. Now their knight on c6 is attacked.}
          Nxd5? {The natural move, and a mistake. Black should move the c6 knight to a5 instead.}
          6. Nxf7 {Give up the knight to drag their king out. It forks the queen and the rook, so the king has to take.}
          Kxf7
          7. Qf3+ {Check, and a second attacker on the knight on d5. The king must come forward to protect it.}
          Ke6
          8. Nc3 {A third attacker on the pinned knight. Their king is stuck in the middle of the board with your pieces all around it.}`,
      },
    ],
  },
  {
    id: 'e5', name: 'King’s pawn against king’s pawn', side: 'b', slot: 'e4', band: 0,
    idea: 'When White opens with the king’s pawn, answer with yours. You take your share of the center and bring pieces out the same way White does. The lines here cover the openings you will meet most, and the early queen attack that wins so many beginner games.',
    lines: [
      {
        id: 'e5-italian', name: 'Main line: against the Italian', kind: 'main', band: 0,
        pgn: `1. e4 e5 {Take your share of the center, and open the way for your bishop and queen.}
          2. Nf3 {White attacks your e5 pawn.}
          Nc6 {Protect the pawn by bringing a knight out.}
          3. Bc4 {The Italian bishop, aimed at your f7 pawn.}
          Bc5 {Put your own bishop on its best square. It aims at f2, White’s weak spot.}
          4. c3
          Nf6 {Bring the other knight out and attack the e4 pawn. One more piece guards your king’s side.}
          5. d3
          d6 {Back up the e5 pawn and let your other bishop out.}
          6. O-O
          O-O {Castle. Both kings are safe and the real game begins.}`,
      },
      {
        id: 'e5-scholar', name: 'Stop the four-move checkmate', kind: 'trap', band: 0,
        pgn: `1. e4 e5
          2. Qh5 {The queen comes out early. It attacks your e5 pawn, and with a bishop on c4 it will aim at checkmate on f7.}
          Nc6 {Protect the e5 pawn first. Don’t chase the queen yet.}
          3. Bc4 {Now the threat is real: queen takes f7 is checkmate.}
          g6 {Block the queen’s path to f7, and attack the queen too.}
          4. Qf3 {The queen aims at f7 again from another square.}
          Nf6 {Block again, this time with a knight coming out. The mate is stopped for good.}
          5. Ne2
          Bg7 {Your bishop finds a home behind the g6 pawn. You are ahead in pieces out, and their queen is in the way of their own knight.}`,
      },
      {
        id: 'e5-ruy', name: 'Against the bishop on b5 (Ruy Lopez)', kind: 'variation', band: 0,
        pgn: `1. e4 e5 2. Nf3 Nc6
          3. Bb5 {The Ruy Lopez. The bishop attacks the knight that protects your e5 pawn.}
          a6 {Ask the bishop what it wants. It can’t win the e5 pawn yet, as you will see in the next line.}
          4. Ba4
          Nf6 {Bring the knight out and attack the e4 pawn.}
          5. O-O
          Be7 {Bring the bishop out to a safe square and get ready to castle.}`,
      },
      {
        id: 'e5-ruy-exchange', name: 'If the bishop takes your knight', kind: 'variation', band: 0,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bb5 a6
          4. Bxc6 {White takes the knight that protected the e5 pawn.}
          dxc6 {Take back with the d pawn. That opens lines for your queen and bishop.}
          5. Nxe5 {It looks like White has won a pawn. You get it straight back.}
          Qd4 {The queen attacks the knight and the e4 pawn at once. White can’t save both.}
          6. Nf3
          Qxe4+ {You win the pawn back with check, and you have kept both your bishops.}`,
      },
      {
        id: 'e5-scotch', name: 'Against an early d4 (Scotch Game)', kind: 'variation', band: 1,
        pgn: `1. e4 e5 2. Nf3 Nc6
          3. d4 {The Scotch Game. White opens the center straight away.}
          exd4 {Take it. Otherwise White takes on e5 and chases your knight.}
          4. Nxd4
          Nf6 {Bring a knight out and attack the e4 pawn.}
          5. Nc3
          Bb4 {Pin the knight that protects e4, so the pawn is under attack again.}
          6. Nxc6
          bxc6 {Take back toward the center. The pawn will support a push to d5.}
          7. Bd3
          d5 {Strike back in the center. Your pieces are out and you are ready to castle.}`,
      },
    ],
  },
  {
    id: 'd5', name: 'Queen’s pawn against queen’s pawn', side: 'b', slot: 'd4', band: 0,
    idea: 'When White opens with the queen’s pawn, answer with yours and keep that pawn on d5 well protected. Then bring the pieces out behind it and castle. It is the solid, sensible answer to everything White can try.',
    lines: [
      {
        id: 'd5-gambit', name: 'Main line: against the Queen’s Gambit', kind: 'main', band: 0,
        pgn: `1. d4 d5 {Take your share of the center, and stop White’s e pawn from joining its neighbor.}
          2. c4 {The Queen’s Gambit. White offers a side pawn to pull your pawn away from the center.}
          e6 {Decline it. The e pawn protects d5, so if White takes, you take back with a pawn and keep your place in the center.}
          3. Nc3 {Another attacker on d5.}
          Nf6 {Another defender, and a piece out.}
          4. Nf3
          Be7 {Bring the bishop out one quiet square, clearing the way to castle.}
          5. Bg5
          O-O {Castle. Your king is safe and the d5 pawn is rock solid.}`,
      },
      {
        id: 'd5-london', name: 'Against the London System', kind: 'variation', band: 0,
        pgn: `1. d4 d5
          2. Bf4 {The London System. White brings this bishop out first and builds the same setup every game.}
          Nf6 {Bring a knight out. It guards the squares in the center.}
          3. e3
          c5 {Challenge White’s center pawn from the side. Your knight will come to c6 behind it.}
          4. c3
          Nc6 {The knight comes out and adds pressure on d4.}
          5. Nd2
          e6 {Open the way for your bishop.}
          6. Ngf3
          Bd6 {Offer to trade off White’s best piece, the London bishop.}`,
      },
      {
        id: 'd5-quiet', name: 'If White just brings pieces out', kind: 'variation', band: 0,
        pgn: `1. d4 d5
          2. Nf3
          Nf6 {Copy the knight move. A good answer to almost anything.}
          3. e3 {White shuts in their own bishop.}
          Bf5 {Bring your bishop out before you play e6, so it doesn’t get shut in behind your own pawns.}
          4. Bd3
          Bxd3 {Trade bishops. Theirs was their better one.}
          5. Qxd3
          e6 {Now it is fine to play e6: the bishop that would have been stuck is already traded.}
          6. O-O
          Be7 {Bring the last bishop out, and castle next move.}`,
      },
    ],
  },

  // ------------------------------------------------------------------ from 800
  {
    id: 'london', name: 'London System', side: 'w', slot: 'w', band: 1,
    idea: 'One setup against almost everything: queen’s pawn, bishop to f4, then pawns on e3 and c3 make a solid triangle. You learn a shape more than a list of moves, and you rarely get caught by a trap.',
    lines: [
      {
        id: 'london-main', name: 'Main line: the London triangle', kind: 'main', band: 1,
        pgn: `1. d4 {Take the center with the queen’s pawn. The queen already protects it.}
          d5
          2. Bf4 {The London bishop. It comes out before you play e3, so it isn’t shut in behind your pawns.}
          Nf6
          3. e3 {The first side of the triangle: it backs up d4 and lets your other bishop out.}
          e6
          4. Nf3 {Bring a knight out. It watches the e5 square, where it would love to jump later.}
          c5 {Black hits your center from the side.}
          5. c3 {The triangle is complete. If Black takes on d4, you take back with a pawn and the center holds.}
          Nc6
          6. Nbd2 {The knight goes here, not to c3, where your own pawn is standing.}
          Bd6 {Black offers to trade off your good bishop.}
          7. Bg3 {Step back and stay protected. If Black takes, you take back with the h pawn and your rook gets an open line.}
          O-O
          8. Bd3 {The last bishop takes aim at Black’s king side. Castle next.}`,
      },
      {
        id: 'london-qb6', name: 'If their queen comes for your b2 pawn', kind: 'variation', band: 1,
        pgn: `1. d4 d5 2. Bf4 Nf6 3. e3
          c5 {Black skips e6 and goes after your center right away.}
          4. Nf3 {The same knight move as in the main line.}
          Nc6
          5. c3 {Complete the triangle before anything else.}
          Qb6 {The one drawback of the London: with the bishop on f4, nothing guards the b2 pawn.}
          6. Qb3 {Meet the queen with your queen. It protects b2, and if Black trades queens you take back with the a pawn and your rook gets an open line.}`,
      },
      {
        id: 'london-kid', name: 'If they put the bishop on g7', kind: 'variation', band: 1,
        pgn: `1. d4
          Nf6 {Black holds back the center pawns.}
          2. Bf4 {The same bishop move. The London doesn’t mind what Black does.}
          g6
          3. e3 {The same pawn move.}
          Bg7
          4. Nf3 {And the same knight move.}
          O-O
          5. Be2 {Here the bishop is better on e2: on d3 it would stare at the solid g6 pawn.}
          d6
          6. h3 {A square for your bishop to hide on, in case a knight comes to h5 to chase it.}
          Nbd7
          7. O-O {Castle. A solid setup with nothing to attack.}`,
      },
    ],
  },
  {
    id: 'two-knights', name: 'Two Knights Defense', side: 'b', slot: 'e4', band: 1,
    idea: 'Against the Italian bishop, bring your second knight out and attack the e4 pawn instead of copying White. It is more active, and it means knowing what to do when White’s knight jumps to g5, the attack you will meet most between 800 and 1200.',
    lines: [
      {
        id: 'two-knights-main', name: 'Main line: when the knight jumps to g5', kind: 'main', band: 1,
        pgn: `1. e4 e5 {Take your share of the center.}
          2. Nf3 Nc6 {Protect the pawn by bringing a knight out.}
          3. Bc4
          Nf6 {The Two Knights. You attack the e4 pawn instead of copying the bishop move.}
          4. Ng5 {White aims a second piece at f7. You can’t add a defender, so you block.}
          d5 {The only good move. The pawn blocks the bishop’s path to f7.}
          5. exd5
          Na5 {Don’t take back on d5: that walks into the Fried Liver, where White gives up the knight on f7. Chase the bishop instead.}
          6. Bb5+
          c6 {Block the check with a pawn. You give up a pawn but your pieces come out fast.}
          7. dxc6
          bxc6 {Take back and attack the bishop again.}
          8. Be2
          h6 {Kick the knight away from your king.}
          9. Nf3
          e4 {And kick it again. You are a pawn down, but your pieces are out and White’s are being pushed around.}`,
      },
      {
        id: 'two-knights-quiet', name: 'If White plays it quietly', kind: 'variation', band: 1,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6
          4. d3 {White protects the pawn and keeps things calm.}
          Bc5 {Now bring the bishop to its best square.}
          5. c3
          d6 {Back up the e5 pawn and let the other bishop out.}
          6. O-O
          O-O {Castle. This is the quiet Italian, and you know it already.}`,
      },
      {
        id: 'two-knights-fork-trick', name: 'Trap: the fork trick', kind: 'trap', band: 1,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6
          4. Nc3 {A natural move that allows a trick.}
          Nxe4 {Take the pawn. It looks like it loses a knight, but you get the piece straight back.}
          5. Nxe4
          d5 {The fork. One pawn attacks the bishop and the knight, so you win one of them back.}
          6. Bd3
          dxe4 {Take the knight. Pieces are even again.}
          7. Bxe4
          Bd6 {Bring the bishop out and protect e5. You have the only pawn in the center and an easy game.}`,
      },
      {
        id: 'two-knights-d4', name: 'If White opens the center', kind: 'variation', band: 1,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6
          4. d4 {White offers a pawn to open lines.}
          exd4 {Take it.}
          5. e5 {The pawn attacks your knight.}
          d5 {Don’t run. Hit the bishop back, and your knight gets the e4 square.}
          6. Bb5
          Ne4 {The knight lands in the middle of the board, protected by the d5 pawn.}
          7. Nxd4
          Bd7 {Unpin your c6 knight, so White can’t win it.}`,
      },
    ],
  },
  {
    id: 'qgd', name: 'Queen’s Gambit Declined', side: 'b', slot: 'd4', band: 1,
    idea: 'You already answer the queen’s pawn with yours and protect it with e6. This goes further: where each piece belongs, how to free the bishop that sits behind your pawns, and a famous trap that wins a piece when White gets greedy.',
    lines: [
      {
        id: 'qgd-main', name: 'Main line: the bishop finds b7', kind: 'main', band: 1,
        pgn: `1. d4 d5 {Take your share of the center.}
          2. c4 e6 {Decline the gambit and protect d5 with a pawn.}
          3. Nc3 Nf6 {A defender for d5, and a piece out.}
          4. Bg5 {White pins your knight to your queen.}
          Be7 {Break the pin. Now the knight is free to move again.}
          5. e3
          O-O {Castle.}
          6. Nf3
          h6 {Ask the bishop to decide: take the knight or step back.}
          7. Bh4
          b6 {The key idea. Your light bishop is shut in by the e6 pawn, so it goes to b7 instead.}
          8. Bd3
          Bb7 {The bishop backs up d5 from the long diagonal. Every piece now has a job.}`,
      },
      {
        id: 'qgd-elephant', name: 'Trap: the Elephant Trap', kind: 'trap', band: 1,
        pgn: `1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5
          Nbd7 {A second way to back up the knight. It also sets a trap.}
          5. cxd5
          exd5 {Take back with the pawn. Your knight on f6 looks pinned, so the d5 pawn looks free.}
          6. Nxd5? {White takes the bait.}
          Nxd5 {Take the knight anyway, and let White have your queen.}
          7. Bxd8
          Bb4+ {The point. White’s only way out of this check is to block with the queen.}
          8. Qd2
          Bxd2+ {You win the queen back.}
          9. Kxd2
          Kxd8 {And you have come out a whole knight ahead.}`,
      },
      {
        id: 'qgd-exchange', name: 'If White trades pawns early', kind: 'variation', band: 1,
        pgn: `1. d4 d5 2. c4 e6 3. Nc3 Nf6
          4. cxd5 {The Exchange. White trades pawns to fix the shape of the center.}
          exd5 {Take back with the pawn. Your light bishop now has an open path.}
          5. Bg5
          Be7 {Break the pin.}
          6. e3
          O-O {Castle.}
          7. Bd3
          c6 {Make the d5 pawn solid, and give your queen the c7 square.}
          8. Qc2
          Nbd7 {The last knight comes out. It heads for f8 later to guard your king.}`,
      },
      {
        id: 'qgd-bf4', name: 'If White’s bishop goes to f4', kind: 'variation', band: 1,
        pgn: `1. d4 d5 2. c4 e6 3. Nc3 Nf6
          4. Nf3
          Be7 {Bring the bishop out and get ready to castle.}
          5. Bf4 {No pin this time.}
          O-O {Castle.}
          6. e3
          c5 {With no pin to worry about, hit the center right away.}
          7. dxc5
          Bxc5 {Take back with the bishop. It has reached an active square in one go.}`,
      },
    ],
  },

  // ------------------------------------------------------------------ from 1200
  {
    id: 'ruy-lopez', name: 'Ruy Lopez', side: 'w', slot: 'w', band: 2,
    idea: 'It starts like the Italian, but the bishop goes one square further and leans on the knight that protects e5. The pressure lasts for a long time, which is why it has been the main opening of strong players for over a century.',
    lines: [
      {
        id: 'ruy-main', name: 'Main line: the Closed Ruy Lopez', kind: 'main', band: 2,
        pgn: `1. e4 {Take the center.} e5
          2. Nf3 {Attack the e5 pawn.} Nc6
          3. Bb5 {The Ruy Lopez. You attack the defender of e5 instead of the f7 pawn.}
          a6
          4. Ba4 {Keep the bishop. Taking the knight doesn’t win the e5 pawn yet, because their queen wins yours back from d4.}
          Nf6
          5. O-O {Castle and ignore the attack on e4. If Black takes it, your rook comes to the open line and wins it back.}
          Be7
          6. Re1 {Now protect e4, because your threat to win e5 is real.}
          b5 {Black chases the bishop off the knight.}
          7. Bb3 {The bishop lands on the Italian diagonal after all, aimed at f7.}
          d6
          8. c3 {Get ready for d4, and give the bishop a hiding square on c2.}
          O-O
          9. h3 {Stop their bishop from pinning your knight on g4. Now d4 is coming.}`,
      },
      {
        id: 'ruy-berlin', name: 'If they play the Berlin', kind: 'variation', band: 2,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bb5
          Nf6 {The Berlin. Black attacks e4 without spending a move on a6.}
          4. d3 {Protect the pawn and keep the queens on.}
          Bc5
          5. c3 {Ready for d4, and a way home for the bishop.}
          O-O
          6. O-O {Castle. A quiet game where you know the plan: pawn to d4 when it is ready.}`,
      },
      {
        id: 'ruy-open', name: 'If they take the e4 pawn', kind: 'variation', band: 2,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O
          Nxe4 {The Open Ruy Lopez. Black takes the pawn you left.}
          6. d4 {Open the center while their king is still in the middle.}
          b5
          7. Bb3 {Step back, still aimed at the center.}
          d5 {Black props up the knight.}
          8. dxe5 {Take the pawn back. Pieces and pawns are even again.}
          Be6
          9. c3 {A square for your bishop on c2, from where it will bother the knight on e4.}`,
      },
      {
        id: 'ruy-steinitz', name: 'Avoid the Noah’s Ark trap', kind: 'trap', band: 2,
        pgn: `1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4
          d6 {Black protects e5 with a pawn. There is a trap behind it: play d4 too soon and their pawns can roll forward and trap your bishop on b3.}
          5. c3 {Get ready first. Now when you play d4, a pawn can take back, and the bishop can step back to c2.}
          Bd7
          6. d4 {Now it is safe. A full center with a pawn behind it.}
          Nf6
          7. O-O {Castle. The trap never happened.}`,
      },
    ],
  },
  {
    id: 'queens-gambit', name: 'Queen’s Gambit', side: 'w', slot: 'w', band: 2,
    idea: 'Open with the queen’s pawn, then offer the pawn beside it. It isn’t a real sacrifice: if Black takes, you get the pawn back and a big center. It leads to slower games where understanding matters more than tricks.',
    lines: [
      {
        id: 'qg-main', name: 'Main line: if they decline', kind: 'main', band: 2,
        pgn: `1. d4 {Take the center with the queen’s pawn.} d5
          2. c4 {The Queen’s Gambit. You offer a side pawn to pull their pawn off the center.}
          e6
          3. Nc3 {A second attacker on d5.}
          Nf6
          4. Bg5 {Pin the knight that defends d5.}
          Be7
          5. e3 {Back up d4 and let the other bishop out. Your dark bishop is already outside the pawns.}
          O-O
          6. Nf3 {The last knight comes out.}
          Nbd7
          7. Rc1 {The rook goes to the line that is about to open when pawns are traded.}
          c6
          8. Bd3 {The bishop takes aim at their king’s side. Castle next.}`,
      },
      {
        id: 'qg-accepted', name: 'If they take the pawn', kind: 'variation', band: 2,
        pgn: `1. d4 d5 2. c4
          dxc4 {The Queen’s Gambit Accepted.}
          3. e3 {The simple way. Your bishop now attacks the pawn, and you will win it back.}
          Nf6
          4. Bxc4 {Pawn back, and the bishop is out on a good square.}
          e6
          5. Nf3 {Bring a knight out.}
          c5
          6. O-O {Castle. You have more of the center and all your pieces come out easily.}`,
      },
      {
        id: 'qg-b5', name: 'Trap: if they try to keep the pawn', kind: 'trap', band: 2,
        pgn: `1. d4 d5 2. c4 dxc4 3. e3
          b5? {Black tries to hold on to the pawn.}
          4. a4 {Attack the pawn that protects the pawn.}
          c6 {Black backs it up.}
          5. axb5 {Trade pawns to open the line.}
          cxb5? {The losing move. Black had to give the pawn back.}
          6. Qf3 {The queen attacks the rook in the corner, and nothing can block without losing a piece.}`,
      },
      {
        id: 'qg-slav', name: 'If they play the Slav', kind: 'variation', band: 2,
        pgn: `1. d4 d5 2. c4
          c6 {The Slav. Black protects d5 without shutting in the bishop.}
          3. Nf3 {Bring a knight out.}
          Nf6
          4. Nc3 {And the other.}
          dxc4 {Now Black takes, planning to keep the pawn with b5.}
          5. a4 {Stop b5, so the pawn on c4 can’t be protected.}
          Bf5
          6. e3 {Open the way for your bishop to take the pawn back.}
          e6
          7. Bxc4 {Pawn back, and all your pieces are coming out.}`,
      },
      {
        id: 'qg-elephant', name: 'Don’t fall for the Elephant Trap', kind: 'trap', band: 2,
        pgn: `1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5
          Nbd7 {This sets a trap. If you trade pawns on d5 and then take the pawn with your knight, their knight takes back, you take their queen, and a bishop check on b4 wins your queen and leaves you a piece down.}
          5. e3 {So don’t go pawn hunting. Carry on bringing pieces out.}
          Be7
          6. Nf3 {The last knight.}
          O-O
          7. Rc1 {You are back in the main line.}`,
      },
    ],
  },
  {
    id: 'caro-kann', name: 'Caro-Kann Defense', side: 'b', slot: 'e4', band: 2,
    idea: 'Answer the king’s pawn with a quiet pawn move, then put your queen’s pawn in the center with support. You get a solid position with no weak spots, and your light bishop comes out before the pawns close behind it.',
    lines: [
      {
        id: 'caro-main', name: 'Main line: the Classical', kind: 'main', band: 2,
        pgn: `1. e4 c6 {Get ready to put a pawn on d5 with a pawn behind it.}
          2. d4 d5 {Challenge the e4 pawn.}
          3. Nc3
          dxe4 {Trade the pawn, so White can’t push past and cramp you.}
          4. Nxe4
          Bf5 {The point of the Caro-Kann: the bishop comes out before you play e6, and it attacks the knight.}
          5. Ng3
          Bg6 {Step back. The bishop is safe here and still looks down the long line.}
          6. h4 {White threatens to trap your bishop with h5.}
          h6 {Make a hiding square for the bishop on h7.}
          7. Nf3
          Nd7 {Stop the knight from jumping into e5.}
          8. h5
          Bh7 {The hiding square you made.}
          9. Bd3
          Bxd3 {Trade the bishops. White’s was aimed at your king’s side.}
          10. Qxd3
          e6 {Now the pawn chain goes up, with your bad bishop already traded. A solid game.}`,
      },
      {
        id: 'caro-advance', name: 'If White pushes past (Advance)', kind: 'variation', band: 2,
        pgn: `1. e4 c6 2. d4 d5
          3. e5 {The Advance. White takes space and shuts the center.}
          Bf5 {Bring the bishop out before e6, as always.}
          4. Nf3
          e6 {Now the pawn chain, with the bishop outside it.}
          5. Be2
          c5 {Attack the base of White’s pawn chain.}
          6. O-O
          Nc6 {More pressure on d4.}`,
      },
      {
        id: 'caro-exchange', name: 'If White trades pawns (Exchange)', kind: 'variation', band: 2,
        pgn: `1. e4 c6 2. d4 d5
          3. exd5
          cxd5 {Take back with the c pawn, keeping a pawn in the center.}
          4. Bd3 {White stops your bishop from using f5.}
          Nc6 {Bring a knight out and attack d4.}
          5. c3
          Nf6 {And the other knight.}
          6. Bf4
          Bg4 {The bishop finds another way out, with an attack on the queen.}
          7. Qb3 {White attacks your b7 pawn.}
          Qd7 {Protect it. Don’t let the queen in.}`,
      },
      {
        id: 'caro-panov', name: 'If White attacks with the c pawn (Panov)', kind: 'variation', band: 2,
        pgn: `1. e4 c6 2. d4 d5 3. exd5 cxd5
          4. c4 {The Panov. White attacks your center pawn at once.}
          Nf6 {Defend d5 with a piece coming out.}
          5. Nc3
          e6 {Make d5 solid. Here the bishop stays home, because d5 needs the support.}
          6. Nf3
          Be7 {Bring the bishop out and castle next.}`,
      },
    ],
  },
  {
    id: 'sicilian', name: 'Sicilian Defense', side: 'b', slot: 'e4', band: 2,
    idea: 'Fight for the center from the side with the c pawn. When White plays d4 you trade it off, and you are left with more center pawns and an open line for your rook. Sharper than the others: for players who want to win with Black.',
    lines: [
      {
        id: 'sicilian-main', name: 'Main line: the Dragon setup', kind: 'main', band: 2,
        pgn: `1. e4 c5 {Fight for the d4 square from the side, and keep your center pawns for later.}
          2. Nf3
          d6 {Stop White’s pawn from pushing to e5, and open the way for your bishop.}
          3. d4
          cxd4 {Trade a side pawn for a center pawn. That trade is the whole idea of the Sicilian.}
          4. Nxd4
          Nf6 {Bring a knight out and attack e4, so White has to protect it with the knight.}
          5. Nc3
          g6 {The Dragon. Your bishop will sit on g7 and look all the way across the board.}
          6. Be3
          Bg7 {The Dragon bishop. Don’t jump the knight to g4 here to chase White’s bishop: a bishop check on b5 wins a piece.}
          7. f3
          O-O {Castle.}
          8. Qd2
          Nc6 {The last knight comes out and challenges the knight on d4.}`,
      },
      {
        id: 'sicilian-alapin', name: 'If White plays c3 (Alapin)', kind: 'variation', band: 2,
        pgn: `1. e4 c5
          2. c3 {The Alapin. White wants to play d4 and take back with a pawn.}
          Nf6 {Attack e4 while the knight on b1 can’t come to c3 to protect it.}
          3. e5
          Nd5 {The knight sits in the middle, and no pawn can chase it yet.}
          4. d4
          cxd4 {Trade on d4.}
          5. cxd4
          d6 {Chip away at the pawn on e5.}
          6. Nf3
          Nc6 {Bring a knight out with more pressure on the center.}`,
      },
      {
        id: 'sicilian-bc4', name: 'If White brings the bishop to c4', kind: 'variation', band: 2,
        pgn: `1. e4 c5
          2. Bc4 {Very common from players who love the Italian. In the Sicilian the bishop isn’t well placed here.}
          e6 {Blunt the bishop. It now stares at a solid pawn.}
          3. Nc3
          Nc6 {Bring a knight out.}
          4. Nf3
          Nf6 {And the other.}
          5. O-O
          d5 {Hit the bishop and take over the center.}
          6. exd5
          exd5 {Take back with the pawn and hit the bishop again. You have the center.}`,
      },
      {
        id: 'sicilian-grand-prix', name: 'If White pushes the f pawn (Grand Prix)', kind: 'variation', band: 2,
        pgn: `1. e4 c5
          2. Nc3
          Nc6 {Bring a knight out and hold the d4 square.}
          3. f4 {The Grand Prix. White plans an attack on your king’s side.}
          g6 {Your bishop goes to g7, where it guards the king and aims at the center.}
          4. Nf3
          Bg7 {The bishop takes the long diagonal.}
          5. Bc4
          e6 {Blunt the bishop, and get ready for d5.}
          6. O-O
          Nge7 {The knight goes here so it doesn’t block the bishop, and it backs up d5.}`,
      },
    ],
  },
  {
    id: 'slav', name: 'Slav Defense', side: 'b', slot: 'd4', band: 2,
    idea: 'Protect your d5 pawn with the c pawn instead of the e pawn. That keeps the way open for your light bishop, the piece that gets stuck in the Queen’s Gambit Declined. Solid, and hard for White to break.',
    lines: [
      {
        id: 'slav-main', name: 'Main line', kind: 'main', band: 2,
        pgn: `1. d4 d5 {Take your share of the center.}
          2. c4 c6 {The Slav. The c pawn protects d5, and the bishop on c8 still has its way out.}
          3. Nf3 Nf6 {Bring a knight out.}
          4. Nc3
          dxc4 {Now take the pawn. White has to spend time getting it back.}
          5. a4 {White stops you from protecting the pawn with b5.}
          Bf5 {The bishop comes out before e6, and it controls e4 so White can’t build a big center.}
          6. e3
          e6 {Open the way for the other bishop.}
          7. Bxc4
          Bb4 {Pin the knight. That keeps White’s e pawn from going forward.}
          8. O-O
          O-O {Castle. Both your bishops are out and working.}`,
      },
      {
        id: 'slav-exchange', name: 'If White trades pawns (Exchange)', kind: 'variation', band: 2,
        pgn: `1. d4 d5 2. c4 c6
          3. cxd5
          cxd5 {Take back with the pawn. The pawns mirror each other.}
          4. Nc3
          Nf6 {Bring a knight out.}
          5. Nf3
          Nc6 {And the other.}
          6. Bf4
          Bf5 {Copy White. The bishop is out before the pawns close.}
          7. e3
          e6 {Now the pawn, with every piece on a good square.}`,
      },
      {
        id: 'slav-quiet', name: 'If White plays e3 early', kind: 'variation', band: 2,
        pgn: `1. d4 d5 2. c4 c6 3. Nf3 Nf6
          4. e3 {White protects the c4 pawn, so there is nothing to take.}
          Bf5 {Bring the bishop out.}
          5. Nc3
          e6 {And close the door behind it.}
          6. Nh4 {White hunts the bishop.}
          Bg6 {Step back. If the knight takes, you take back toward the center and your rook gets an open line.}
          7. Nxg6
          hxg6 {Take toward the center. The rook on h8 now has an open line.}`,
      },
      {
        id: 'slav-semi', name: 'Don’t bring the bishop out too soon', kind: 'trap', band: 2,
        pgn: `1. d4 d5 2. c4 c6
          3. Nc3
          Nf6 {Bring a knight out.}
          4. e3 {With the knight on c3 instead of f3, bishop to f5 is a mistake here: White trades on d5 and plays queen to b3, hitting both b7 and d5.}
          e6 {So keep the bishop home this time and build the pawn wall.}
          5. Nf3
          Nbd7 {Bring the knight out behind the pawns.}
          6. Bd3
          dxc4 {Take now, when White’s bishop has just moved. It has to move again to take back.}
          7. Bxc4
          b5 {Gain time on the bishop. Your own bishop will come out on b7.}`,
      },
    ],
  },
  {
    id: 'kings-indian', name: 'King’s Indian Defense', side: 'b', slot: 'd4', band: 2,
    idea: 'Let White build a big center, set your pieces up behind it, then strike back with a pawn to e5. The same setup works against almost any White start, and the games turn into attacks on White’s king.',
    lines: [
      {
        id: 'kid-main', name: 'Main line: the Classical', kind: 'main', band: 2,
        pgn: `1. d4 Nf6 {Bring a knight out and stop White from playing e4 at once.}
          2. c4 g6 {Make room for the bishop on g7.}
          3. Nc3 Bg7 {The bishop looks down the long diagonal at White’s center.}
          4. e4
          d6 {Stop the e pawn from pushing on, and get ready for your own pawn to come to e5.}
          5. Nf3
          O-O {Castle before the fight starts.}
          6. Be2
          e5 {The strike. It is safe: if White wins this pawn, you win the e4 pawn back.}
          7. O-O
          Nc6 {More pressure on d4, to make White decide what to do with the center.}
          8. d5
          Ne7 {The knight heads for the king’s side, where your attack will be.}`,
      },
      {
        id: 'kid-exchange', name: 'If White grabs the e5 pawn', kind: 'variation', band: 2,
        pgn: `1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. Nf3 O-O 6. Be2 e5
          7. dxe5
          dxe5 {Take back.}
          8. Qxd8
          Rxd8 {Take back with the rook, which now owns the open line.}
          9. Nxe5 {White takes the pawn. You get it straight back.}
          Nxe4 {Take their center pawn. Your bishop on g7 now attacks the knight on e5.}
          10. Nxe4
          Bxe5 {Pawns are even again, and your two bishops are strong on the open board.}`,
      },
      {
        id: 'kid-samisch', name: 'If White builds a pawn wall with f3', kind: 'variation', band: 2,
        pgn: `1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6
          5. f3 {The Sämisch. White makes e4 rock solid and plans to attack on your king’s side.}
          O-O {Castle anyway.}
          6. Be3
          e5 {The same strike in the center.}
          7. d5
          Nh5 {Move the knight out of the f pawn’s way.}
          8. Qd2
          f5 {The second strike, and the start of your play on the king’s side.}`,
      },
      {
        id: 'kid-london', name: 'Against the London System', kind: 'variation', band: 2,
        pgn: `1. d4 Nf6
          2. Bf4
          g6 {The same setup works here.}
          3. e3
          Bg7 {The bishop takes the long diagonal.}
          4. Nf3
          O-O {Castle.}
          5. Be2
          d6 {Get ready for e5, which will also hit the London bishop.}
          6. h3
          Nfd7 {Step back to clear the way for the f pawn and to back up e5.}
          7. O-O
          e5 {The strike, with an attack on the bishop.}`,
      },
    ],
  },
];
