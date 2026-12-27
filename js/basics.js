// Chess basics: lessons for someone who has never played. How the board is named,
// how each piece moves, and the rules up to checkmate, stalemate and the special moves.
// The screens are in js/basics-mode.js. After editing run `node scripts/check_basics.mjs`.
//
// A lesson is a list of steps. Every step has `fen` (just the pieces, or a whole FEN when
// castling rights, the turn or en passant matter) and `text` (HTML). The kinds, by `t`:
//   say   Something to read. arrows: ['d4d8'] in blue, attack: ['a2h2'] in orange, circles: ['e4'],
//         demo: moves (UCI) played on the board for the learner to watch.
//   go    Move White's pieces, turn after turn, until every square in `stars` has been landed on.
//   move  One move in a real position. ok: a list of moves (UCI), or 'any' (any legal move),
//         'check' (any move that gives check) or 'mate' (any move that checkmates).
//         no: what to say about a wrong try. reply: the other side's answer, played afterwards.
//   tap   Tap squares. squares: the ones to find, or of: 'g1' for every square the piece there can move to.
//   pick  A question. options: the answers, answer: the place of the right one, why: said once it's found.
//         is: 'check' | 'mate' | 'stalemate' | 'none' is what the position really is, for the check script.
// A step can also have last: ['d7', 'd5'] (the move just played, lit on the board) and side: 'b' (see it from Black's side).

import { Chess } from './vendor/chess.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const VALUES = '<span class="bs-values"><span>Pawn <b>1</b></span><span>Knight <b>3</b></span><span>Bishop <b>3</b></span><span>Rook <b>5</b></span><span>Queen <b>9</b></span></span>';

export const GROUPS = [
  { name: 'The board and the pieces', ids: ['board', 'rook', 'bishop', 'queen', 'king', 'knight', 'pawn', 'setup'] },
  { name: 'The rules of the game', ids: ['values', 'check', 'mate', 'stalemate', 'castling', 'promotion', 'enpassant'] },
  { name: 'Putting it together', ids: ['first'] },
];

export const LESSONS = [
  {
    id: 'board', name: 'The board', what: 'Files, ranks and how squares are named', piece: null,
    steps: [
      { t: 'say', fen: START, text: 'Chess is played by two people on a board of 64 squares. One has the white pieces and one has the black. White always moves first, and then you take turns, one move each.' },
      { t: 'say', fen: '8/8/8/8/8/8/8/8', arrows: ['e1e8'], text: 'The columns are called <b>files</b>. Each has a letter, from <b>a</b> on White’s left to <b>h</b> on the right. The arrow runs up the e file.' },
      { t: 'say', fen: '8/8/8/8/8/8/8/8', arrows: ['a4h4'], text: 'The rows are called <b>ranks</b>. They are numbered <b>1</b> to <b>8</b>, starting from White’s side. The arrow runs along rank 4.' },
      { t: 'say', fen: '8/8/8/8/8/8/8/8', circles: ['e4'], text: 'Every square is named by its letter, then its number. The circled square is on the e file and on rank 4, so it is called <b>e4</b>.' },
      { t: 'tap', fen: '8/8/8/8/8/8/8/8', squares: ['e4'], text: 'Your turn. Tap the square <b>e4</b>. The letters and numbers are along the edges of the board.' },
      { t: 'tap', fen: '8/8/8/8/8/8/8/8', squares: ['g7'], text: 'Now tap <b>g7</b>.' },
      { t: 'tap', fen: '8/8/8/8/8/8/8/8', squares: ['a1', 'h8'], text: 'Tap the two corners <b>a1</b> and <b>h8</b>. They are joined by the longest diagonal on the board.' },
      { t: 'tap', fen: '8/8/8/8/8/8/8/8', squares: ['h1'], text: 'Tap <b>h1</b>, the corner on White’s right. It is always a light square. When you set up a real board, remember “light on the right”.' },
      { t: 'say', fen: START, text: 'That is the whole board. Square names are how chess moves are written down and talked about, so they are worth knowing well. The squares trainer under Practice makes you quick at them.' },
    ],
  },
  {
    id: 'rook', name: 'The rook', what: 'Straight lines, as far as it likes', piece: 'R',
    steps: [
      { t: 'say', fen: '8/8/8/8/3R4/8/8/8', arrows: ['d4d8', 'd4d1', 'd4a4', 'd4h4'], text: 'This is the <b>rook</b>. It moves in straight lines: forward, backward or sideways, as far as it likes.' },
      { t: 'go', fen: '8/8/8/8/8/8/8/R7', stars: ['a6'], text: 'Move the rook to the star. Tap the rook, then tap the square, or drag it there.' },
      { t: 'go', fen: '8/8/8/8/8/8/8/R7', stars: ['a7', 'g7', 'g2'], text: 'Collect all three stars. The rook can’t move diagonally, so it has to turn corners.' },
      { t: 'say', fen: '8/8/8/3P4/8/8/3R4/8', arrows: ['d2d4'], text: 'A rook can’t jump over pieces. Here its own pawn on d5 is in the way, so going up the file it can reach d3 and d4, and no further.' },
      { t: 'go', fen: '8/8/3p4/8/8/8/3R4/8', stars: ['d6'], text: 'The rook <b>captures</b> the same way it moves. It lands on the square of an enemy piece, and that piece comes off the board. Capture the black pawn.' },
      { t: 'go', fen: '8/8/8/n4b2/8/8/5p2/R7', stars: ['a5', 'f5', 'f2'], text: 'Capture all three black pieces. You can’t jump over them, so think about the order.' },
      { t: 'say', fen: START, circles: ['a1', 'h1', 'a8', 'h8'], text: 'Each side starts with two rooks, in the corners. Rooks are strong pieces, and they are at their best on files with no pawns in the way.' },
    ],
  },
  {
    id: 'bishop', name: 'The bishop', what: 'Diagonals, always on one color', piece: 'B',
    steps: [
      { t: 'say', fen: '8/8/8/8/3B4/8/8/8', arrows: ['d4a7', 'd4h8', 'd4a1', 'd4g1'], text: 'This is the <b>bishop</b>. It moves diagonally, as far as it likes.' },
      { t: 'go', fen: '8/8/8/8/8/8/8/2B5', stars: ['h6'], text: 'Move the bishop to the star.' },
      { t: 'go', fen: '8/8/8/8/8/8/8/2B5', stars: ['a3', 'f8'], text: 'Collect both stars.' },
      { t: 'say', fen: '8/8/8/8/8/8/8/2B2B2', circles: ['c1', 'f1'], text: 'A bishop never leaves the color it starts on. You get two of them: one that lives on the dark squares and one on the light squares. Together they cover the whole board.' },
      { t: 'go', fen: '8/8/4p3/8/2p5/7p/8/5B2', stars: ['c4', 'e6', 'h3'], text: 'Like the rook, the bishop captures the way it moves, and it can’t jump. Capture all three pawns.' },
      { t: 'pick', fen: '8/8/8/3p4/8/8/8/2B5', text: 'Could this bishop ever capture the pawn, if the pawn stayed where it is?', options: ['Yes', 'No'], answer: 1, why: 'The bishop is on a dark square and the pawn is on a light one. This bishop can never reach it.' },
      { t: 'say', fen: START, circles: ['c1', 'f1', 'c8', 'f8'], text: 'Bishops start next to the king and queen. They like long, open diagonals, so pawns that block them make them weaker.' },
    ],
  },
  {
    id: 'queen', name: 'The queen', what: 'A rook and a bishop in one', piece: 'Q',
    steps: [
      { t: 'say', fen: '8/8/8/8/3Q4/8/8/8', arrows: ['d4d8', 'd4d1', 'd4a4', 'd4h4', 'd4a7', 'd4h8', 'd4a1', 'd4g1'], text: 'This is the <b>queen</b>, the strongest piece. She moves like a rook and a bishop put together: straight or diagonally, as far as she likes.' },
      { t: 'go', fen: '8/8/8/8/8/8/8/3Q4', stars: ['d7', 'h3'], text: 'Collect both stars. One is a straight move and one is a diagonal move.' },
      { t: 'go', fen: '8/8/p4n2/8/8/8/8/Q4r2', stars: ['a6', 'f6', 'f1'], text: 'The queen captures the way she moves, and she can’t jump either. Capture all three black pieces.' },
      { t: 'go', fen: '4r3/8/8/8/b7/8/4n3/3Q4', stars: ['a4', 'e8', 'e2'], text: 'Capture all three black pieces in as few moves as you can. It can be done in three.' },
      { t: 'say', fen: START, circles: ['d1', 'd8'], text: 'Each side has one queen. Because she is worth so much, take care of her: losing the queen for a smaller piece usually loses the game.' },
    ],
  },
  {
    id: 'king', name: 'The king', what: 'One square at a time, and never into danger', piece: 'K',
    steps: [
      { t: 'say', fen: '8/8/8/8/3K4/8/8/8', arrows: ['d4d5', 'd4e5', 'd4e4', 'd4e3', 'd4d3', 'd4c3', 'd4c4', 'd4c5'], text: 'This is the <b>king</b>. He moves one square in any direction. He is slow, but the whole game is about him.' },
      { t: 'go', fen: '8/8/8/8/8/8/8/4K3', stars: ['f3'], text: 'Walk the king to the star. It takes two moves.' },
      { t: 'say', fen: '8/8/8/8/8/8/r7/4K3', attack: ['a2h2'], text: 'The king may never step onto a square that an enemy piece attacks. The black rook attacks every square of the second rank, so this king can’t go up to d2, e2 or f2.' },
      { t: 'tap', fen: '8/8/8/8/8/8/r7/4K3', of: 'e1', text: 'Tap the squares this king can move to.' },
      { t: 'go', fen: '8/8/8/4n3/3K4/8/8/8', stars: ['e5'], text: 'The king captures the way he moves. Capture the knight.' },
      { t: 'tap', fen: '8/8/8/2b5/8/4K3/8/8', of: 'e3', text: 'The black bishop attacks some of the squares around the king. Tap every square the king can safely move to.' },
      { t: 'say', fen: START, circles: ['e1', 'e8'], text: 'Each side has one king. If your king is attacked and can’t be saved, you lose. That is checkmate, and it has a lesson of its own.' },
    ],
  },
  {
    id: 'knight', name: 'The knight', what: 'An L-shaped jump over anything', piece: 'N',
    steps: [
      { t: 'say', fen: '8/8/8/8/3N4/8/8/8', arrows: ['d4c6', 'd4e6', 'd4f5', 'd4f3', 'd4e2', 'd4c2', 'd4b3', 'd4b5'], text: 'This is the <b>knight</b>. It moves in an L shape: two squares in a straight line, then one square to the side.' },
      { t: 'tap', fen: '8/8/8/8/8/8/8/6N1', of: 'g1', text: 'Tap the three squares this knight can jump to.' },
      { t: 'tap', fen: '8/8/8/3N4/8/8/8/8', of: 'd5', text: 'In the middle of the board a knight has eight squares to choose from. Tap them all.' },
      { t: 'say', fen: START, arrows: ['g1f3', 'g1h3', 'b1c3', 'b1a3'], text: 'The knight is the only piece that can jump over others. At the start of a game the knights are the only pieces that can move before a pawn does.' },
      { t: 'go', fen: '8/8/8/8/8/8/8/1N6', stars: ['c3', 'e4'], text: 'Collect both stars.' },
      { t: 'go', fen: '8/8/8/8/8/8/8/N7', stars: ['c2', 'e3', 'g4'], text: 'Collect all three. Notice that a knight on a dark square always lands on a light one, and the other way around.' },
      { t: 'go', fen: '8/8/8/8/4r3/8/PPP5/1N6', stars: ['e4'], text: 'The knight captures on the square where it lands. Jump over your own pawns, then capture the rook. It takes two jumps.' },
      { t: 'say', fen: '8/8/8/8/3N4/8/8/N7', circles: ['d4', 'a1'], text: 'Knights are strongest near the middle, where they reach eight squares. In a corner a knight reaches only two. “A knight on the rim is dim.”' },
    ],
  },
  {
    id: 'pawn', name: 'The pawn', what: 'Forward to move, diagonally to capture', piece: 'P',
    steps: [
      { t: 'say', fen: '8/8/8/8/8/8/4P3/8', arrows: ['e2e3', 'e2e4'], text: 'This is the <b>pawn</b>. It moves straight forward, one square at a time. On its very first move a pawn may go two squares instead.' },
      { t: 'go', fen: '8/8/8/8/8/8/4P3/8', stars: ['e5'], text: 'Push the pawn to the star. Pawns are the only pieces that can never move backward.' },
      { t: 'say', fen: '8/8/8/3p1p2/4P3/8/8/8', arrows: ['e4d5', 'e4f5'], text: 'Pawns are also the only pieces that capture differently from how they move. A pawn captures one square <b>diagonally forward</b>.' },
      { t: 'go', fen: '8/8/8/3p4/4P3/8/8/8', stars: ['d5'], text: 'Capture the black pawn.' },
      { t: 'say', fen: '8/8/8/4p3/4P3/8/8/8', text: 'A pawn can’t capture straight ahead. With a piece right in front of them, these two pawns are both stuck.' },
      { t: 'tap', fen: '8/8/8/3nb3/2rP4/2q5/8/8', squares: ['e5'], text: 'Which black piece can the white pawn capture? Tap it.' },
      { t: 'go', fen: '8/8/8/8/3p4/2p5/1P6/8', stars: ['c3', 'd4'], text: 'Capture both black pawns.' },
      { t: 'say', fen: START, text: 'Each side has eight pawns. One pawn is weak, but together they shape the whole game. And a pawn that reaches the far end of the board turns into a stronger piece. That is in the lesson on promotion.' },
    ],
  },
  {
    id: 'setup', name: 'Setting up the board', what: 'Where every piece starts', piece: null,
    steps: [
      { t: 'say', fen: START, text: 'This is how every game starts. Each side has 8 pawns, 2 rooks, 2 knights, 2 bishops, a queen and a king. The pawns stand in front, and the pieces behind them.' },
      { t: 'say', fen: START, circles: ['a1', 'h1', 'b1', 'g1', 'c1', 'f1'], text: 'From the outside in: rooks in the corners, knights next to them, then bishops.' },
      { t: 'say', fen: START, circles: ['d1', 'd8'], text: 'The queen goes on her own color. White’s queen starts on a light square, d1, and Black’s on a dark square, d8. The king takes the square that is left.' },
      { t: 'tap', fen: START, squares: ['d1'], text: 'Tap White’s queen.' },
      { t: 'tap', fen: START, squares: ['b8', 'g8'], text: 'Tap both of Black’s knights.' },
      { t: 'tap', fen: START, squares: ['e1', 'e8'], text: 'Tap the two kings. They start facing each other on the same file.' },
      { t: 'pick', fen: START, text: 'Who makes the first move of the game?', options: ['White', 'Black', 'Whoever wants to'], answer: 0, why: 'White always moves first. After that the players take turns, and you can’t skip a turn.' },
      { t: 'move', fen: START, ok: ['e2e4'], no: 'Find the pawn in front of White’s king, on e2, and move it two squares to e4.', text: 'Make a first move. Push the pawn in front of your king two squares forward.' },
    ],
  },
  {
    id: 'values', name: 'Captures and trades', what: 'What each piece is worth', piece: null,
    steps: [
      { t: 'say', fen: '8/8/8/8/1PNBRQ2/8/8/8', text: `Players count pieces in points, to judge who is ahead. ${VALUES} The king has no number, because losing him loses the game.` },
      { t: 'move', fen: '8/3r4/8/7p/n7/8/8/3Q4', ok: ['d1d7'], no: 'That wins something, but not the most. A rook is worth 5 points, more than the pawn (1) or the knight (3).', text: 'Your queen can capture three different pieces. Capture the one that is worth the most.' },
      { t: 'say', fen: '8/1p6/2r5/8/8/5B2/8/8', arrows: ['f3c6'], attack: ['b7c6'], text: 'A <b>trade</b> is when both sides capture. Here your bishop can take the rook, and then the pawn takes your bishop. You give up 3 points and get 5, so you come out 2 ahead.' },
      { t: 'pick', fen: '8/8/2p5/3p4/8/8/8/3Q4', text: 'Your queen can capture the pawn on d5. The pawn on c6 protects it, and would capture your queen back. Is taking the pawn a good idea?', options: ['Yes', 'No'], answer: 1, why: 'You would win 1 point and lose 9. A piece that is protected like this is said to be defended.' },
      { t: 'move', fen: '8/8/1p6/2n2b2/8/8/8/2R2R2', ok: ['f1f5'], no: 'The pawn on b6 protects that knight, and would take your rook back. You would give 5 points for 3. Look for the piece that nothing protects.', text: 'One of these black pieces is defended by the pawn and the other is not. Capture the one that is free.' },
      { t: 'pick', fen: '8/8/4p3/3r4/8/2N5/8/8', text: 'Your knight can capture the rook on d5. The pawn on e6 protects the rook, and would capture your knight back. Is taking the rook a good idea?', options: ['Yes', 'No'], answer: 0, why: 'You give a knight (3) and get a rook (5), so you come out 2 points ahead. Players call that “winning the exchange”.' },
      { t: 'say', fen: START, text: 'Before every capture, ask two questions: what do I get, and what can they take back? Most games between new players are decided by pieces left where they can be taken for free.' },
    ],
  },
  {
    id: 'check', name: 'Check', what: 'When a king is attacked, and the three ways out', piece: null,
    steps: [
      { t: 'say', fen: '4k3/8/8/8/8/8/8/4R1K1 b - - 0 1', attack: ['e1e8'], text: 'When a piece attacks the enemy king, that is <b>check</b>. The king is never actually captured. Instead, the side in check must get out of it on the very next move.' },
      { t: 'say', fen: '4k3/8/8/8/8/8/8/4R1K1 b - - 0 1', attack: ['e1e8'], text: 'There are three ways out of check: <b>move</b> the king to a safe square, <b>block</b> the attack with another piece, or <b>capture</b> the piece that is giving check.' },
      { t: 'move', fen: '4r1k1/8/8/8/8/8/5PPP/4K3 w - - 0 1', ok: 'any', text: 'The black rook is checking your king. Move the king to a safe square.' },
      { t: 'move', fen: '6k1/8/8/8/8/3B4/5PPP/2r3K1 w - - 0 1', ok: 'any', text: 'Here the king has no safe square: the rook attacks the whole first rank, and his own pawns are in the way. Block the check by putting your bishop between the rook and the king.' },
      { t: 'move', fen: '6k1/8/8/8/8/8/5PPP/R3q1K1 w - - 0 1', ok: ['a1e1'], no: 'Use the rook on a1. It can slide along the first rank and capture the queen.', text: 'The black queen is giving check, and nothing protects her. Capture her.' },
      { t: 'move', fen: '4k3/8/8/8/8/8/8/R5K1 w - - 0 1', ok: 'check', no: 'That doesn’t attack the black king. Put the rook on the same file or the same rank as the king, with nothing in between.', text: 'Now give a check yourself. Move your rook so that it attacks the black king.' },
      { t: 'pick', fen: '4r1k1/8/8/8/8/8/4P3/4K3 w - - 0 1', is: 'none', text: 'Is White’s king in check?', options: ['Yes', 'No'], answer: 1, why: 'The pawn on e2 stands between the rook and the king, so the rook’s attack is blocked.' },
      { t: 'say', fen: '4r1k1/8/8/8/8/8/4B3/4K3 w - - 0 1', attack: ['e8e2'], text: 'One more rule: you may never make a move that puts or leaves your own king in check. Here the bishop can’t move away, because that would uncover the rook’s attack. In the app such moves simply aren’t offered.' },
    ],
  },
  {
    id: 'mate', name: 'Checkmate', what: 'How a game is won', piece: null,
    steps: [
      { t: 'say', fen: '3R2k1/5ppp/8/8/8/8/8/6K1 b - - 0 1', attack: ['d8g8'], text: 'When a king is in check and there is no way out, that is <b>checkmate</b>. The game ends at once, and the player who gave it wins. Checkmate is the goal of chess.' },
      { t: 'say', fen: '3R2k1/5ppp/8/8/8/8/8/6K1 b - - 0 1', attack: ['d8g8'], text: 'Check the three ways out. <b>Move?</b> The rook attacks f8 and h8, and the king’s own pawns fill the squares in front. <b>Block?</b> Nothing can get between. <b>Capture?</b> Nothing attacks the rook. So it is checkmate.' },
      { t: 'move', fen: '6k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1', ok: 'mate', text: 'Your turn. Checkmate the black king in one move.' },
      { t: 'move', fen: 'k7/8/1K6/8/8/8/8/6Q1 w - - 0 1', ok: 'mate', text: 'Your king keeps the black king in the corner. Find the queen move that is checkmate.' },
      { t: 'move', fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', ok: 'mate', text: 'A queen can checkmate right next to the king, as long as another piece protects her so the king can’t capture her. Find the checkmate. Your bishop will help.' },
      { t: 'move', fen: '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1', ok: 'mate', text: 'The black king is boxed in by his own pieces. One piece can jump in and give a check that nothing can block. Find the checkmate.' },
      { t: 'pick', fen: 'R5k1/5pp1/7p/8/8/8/8/6K1 b - - 0 1', is: 'check', text: 'It is Black’s move. Is this check, or checkmate?', options: ['Only check', 'Checkmate'], answer: 0, why: 'The king can step up to h7, so the game goes on.' },
      { t: 'pick', fen: 'R5k1/1R6/8/8/8/8/8/6K1 b - - 0 1', is: 'mate', text: 'And this one, with Black to move?', options: ['Only check', 'Checkmate'], answer: 1, why: 'One rook gives check along the back rank, and the other guards every square on the rank in front. The king has nowhere to go.' },
      { t: 'say', fen: START, text: 'In your own games, when you give check, ask the three questions for your opponent: can the king move, can they block, can they capture? If all three answers are no, you have won.' },
    ],
  },
  {
    id: 'stalemate', name: 'Stalemate and draws', what: 'Games that nobody wins', piece: null,
    steps: [
      { t: 'say', fen: 'k7/2Q5/1K6/8/8/8/8/8 b - - 0 1', text: 'Not every game has a winner. Here it is Black’s move. The king is <b>not</b> in check, but every square he could step to is attacked, and Black has no other piece to move. That is <b>stalemate</b>, and the game is a draw.' },
      { t: 'say', fen: 'k7/2Q5/1K6/8/8/8/8/8 b - - 0 1', text: 'White is a whole queen ahead here and still only draws. So when you are winning, make sure every move either gives check or leaves your opponent something to move.' },
      { t: 'pick', fen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', is: 'stalemate', text: 'Black to move. Checkmate or stalemate?', options: ['Checkmate', 'Stalemate'], answer: 1, why: 'Nothing attacks the king where he stands, and he has no safe square to move to. It is a draw.' },
      { t: 'pick', fen: '7k/6Q1/5K2/8/8/8/8/8 b - - 0 1', is: 'mate', text: 'Black to move. Checkmate or stalemate?', options: ['Checkmate', 'Stalemate'], answer: 0, why: 'The queen is giving check, the king can’t capture her because White’s king protects her, and there is no safe square.' },
      { t: 'move', fen: 'k7/8/1K6/8/8/8/7Q/8 w - - 0 1', ok: 'mate', text: 'Find the checkmate. Be careful: one tempting queen move here is stalemate.' },
      { t: 'say', fen: '8/8/4k3/8/8/4K3/8/8', text: 'A game is also a draw when neither side has enough pieces left to checkmate, such as king against king. It is a draw when the same position comes up three times, when 50 moves go by with no capture and no pawn move, or when both players simply agree to one.' },
    ],
  },
  {
    id: 'castling', name: 'Castling', what: 'A king move that gets him to safety', piece: null,
    steps: [
      { t: 'say', fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', demo: ['e1g1'], text: '<b>Castling</b> is a special move for the king and a rook together. The king goes two squares toward the rook, and the rook hops over him to the square on his other side. It is the only move that moves two pieces.' },
      { t: 'move', fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', ok: ['e1g1'], no: 'To castle, move the king two squares toward the rook on h1. The rook moves by itself.', text: 'Castle on the short side. Move your king two squares to the right, to g1.' },
      { t: 'move', fen: 'r3kbnr/ppp1pppp/2nq4/3p1b2/3P1B2/2NQ4/PPP1PPPP/R3KBNR w KQkq - 6 5', ok: ['e1c1'], no: 'Move the king two squares to the left, to c1.', text: 'You can castle on the long side too. Move your king two squares to the left, to c1.' },
      { t: 'say', fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', text: 'You may castle only when all of this is true: the king has never moved, that rook has never moved, the squares between them are empty, the king is not in check, and he doesn’t pass over or land on a square that is attacked.' },
      { t: 'pick', fen: '4k3/8/8/8/1b6/8/8/R3K2R w KQ - 0 1', is: 'check', text: 'Neither the king nor the rooks have moved. Can White castle right now?', options: ['Yes', 'No'], answer: 1, why: 'The bishop is giving check, and you can’t castle out of check. White can castle later, if the king hasn’t had to move.' },
      { t: 'pick', fen: '4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1', is: 'none', text: 'Can White castle on the short side, toward the rook on h1?', options: ['Yes', 'No'], answer: 1, why: 'The king would pass over f1, and the black rook attacks that square. Castling on the long side is still allowed.' },
      { t: 'say', fen: 'r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQ1RK1 w - - 0 1', circles: ['g1', 'g8'], text: 'Castle early in most of your games. The king ends up safe behind a wall of pawns, and the rook comes toward the middle where it can do some work.' },
    ],
  },
  {
    id: 'promotion', name: 'Promotion', what: 'A pawn that reaches the end becomes a new piece', piece: null,
    steps: [
      { t: 'say', fen: '8/4P3/8/8/8/8/8/8', demo: ['e7e8q'], text: 'When a pawn reaches the far end of the board it must turn into a queen, a rook, a bishop or a knight. This is <b>promotion</b>, and it happens as part of the same move.' },
      { t: 'move', fen: '8/4P1k1/8/8/8/8/8/4K3 w - - 0 1', ok: ['e7e8q'], no: 'Choose the queen. She is the strongest piece, and almost always the right choice.', text: 'Move the pawn to the last rank, then choose a queen.' },
      { t: 'say', fen: '3Q4/6k1/8/8/8/8/3Q4/4K3', text: 'It doesn’t matter which pieces you still have. You can have two queens, or even more. This is why a pawn that gets close to the far end becomes very dangerous.' },
      { t: 'move', fen: '3r2k1/4P3/8/8/8/8/8/4K3 w - - 0 1', ok: ['e7d8q'], no: 'On e8 the rook would simply capture your new queen. Capture the rook with the pawn instead, and choose a queen.', text: 'A pawn can promote by capturing, too. Find the best way to promote here.' },
      { t: 'move', fen: '8/8/8/8/8/5k2/4p3/6K1 b - - 0 1', side: 'b', ok: ['e2e1q'], no: 'Move the black pawn down to e1 and choose a queen.', text: 'Black’s pawns move down the board and promote on rank 1. You are Black here. Promote your pawn.' },
      { t: 'say', fen: START, text: 'In the endgame, when few pieces are left, the whole fight is often about getting one pawn to the far end. Whoever makes a new queen first usually wins.' },
    ],
  },
  {
    id: 'enpassant', name: 'En passant', what: 'The one odd pawn capture', piece: null,
    steps: [
      { t: 'say', fen: '4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1', demo: ['d7d5', 'e5d6'], text: '<b>En passant</b> is French for “in passing”. When an enemy pawn moves two squares and lands right beside your pawn, you may capture it as if it had moved only one square. Watch.' },
      { t: 'move', fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', last: ['d7', 'd5'], ok: ['e5d6'], no: 'Move your pawn diagonally to d6, the square the black pawn skipped over.', text: 'Black’s pawn has just gone from d7 to d5. Capture it en passant: move your pawn diagonally to d6, the square it skipped.' },
      { t: 'say', fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', last: ['d7', 'd5'], text: 'There are three conditions. Only a pawn can do it, only to a pawn that has just moved two squares, and only on the very next move. If you play something else first, the chance is gone.' },
      { t: 'pick', fen: '4k3/8/8/3pP3/8/8/8/4K3 w - - 0 9', text: 'Here Black’s pawn reached d5 some moves ago, one square at a time. Can White capture it en passant?', options: ['Yes', 'No'], answer: 1, why: 'En passant only works right after a pawn moves two squares in one go.' },
      { t: 'move', fen: '4k3/8/8/8/5pP1/8/8/4K3 b - g3 0 1', side: 'b', last: ['g2', 'g4'], ok: ['f4g3'], no: 'Move your pawn diagonally to g3, the square the white pawn skipped over.', text: 'It works for Black as well. You are Black, and White’s pawn has just gone from g2 to g4. Capture it en passant.' },
      { t: 'say', fen: START, text: 'En passant doesn’t come up often, but now it won’t surprise you. That is the last of the rules of chess.' },
    ],
  },
  {
    id: 'first', name: 'Your first game', what: 'How to start, and what to think about on each move', piece: null,
    steps: [
      { t: 'say', fen: START, text: 'You know all the rules now. A game is won by checkmate. Players also <b>resign</b> when they are sure to lose, and some games end in a draw.' },
      { t: 'say', fen: START, circles: ['d4', 'e4', 'd5', 'e5'], text: 'The first few moves are called the <b>opening</b>. Three habits will get you through it: put a pawn in the center, bring your knights and bishops out, and castle your king to safety.' },
      { t: 'move', fen: START, ok: ['e2e4', 'd2d4'], reply: { e2e4: 'e7e5', d2d4: 'd7d5' }, no: 'Start with a pawn in the center: the one in front of your king or your queen, two squares forward.', text: 'Start the game. Put a pawn in the center, two squares forward.' },
      { t: 'move', fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', last: ['e7', 'e5'], ok: ['g1f3'], reply: { g1f3: 'b8c6' }, no: 'Bring the knight from g1 out to f3. From there it attacks Black’s pawn on e5.', text: 'Black answered in the center too. Now bring out a knight: jump the one on g1 to f3, where it attacks Black’s pawn.' },
      { t: 'move', fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', last: ['b8', 'c6'], ok: ['f1c4', 'f1b5'], reply: { f1c4: 'f8c5', f1b5: 'a7a6' }, no: 'Bring the bishop from f1 out to c4, where it points at the weak square next to Black’s king.', text: 'Black defended the pawn with a knight. Next, bring out your bishop from f1 to an active square, such as c4.' },
      { t: 'move', fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', last: ['f8', 'c5'], ok: ['e1g1'], no: 'The squares between your king and the rook on h1 are empty now. Castle: move the king two squares to g1.', text: 'Your knight and bishop are out, so the way is clear. Castle your king to safety.' },
      { t: 'say', fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 5 4', text: 'Four moves, and you have a pawn in the center, two pieces out and a safe king. That is a good opening. This one is called the Italian Game, and you can learn it properly under Practice, Openings.' },
      { t: 'say', fen: START, text: 'For every move after that, ask three things. What does their last move threaten? Is the square I am moving to safe? Can I give check or capture something for free? Those three questions win most games between new players.' },
    ],
  },
];

export const lessonById = (id) => LESSONS.find((l) => l.id === id) || null;

// ---------- The rules the lessons run on ----------

/** A position from a step. Boards without kings are fine. */
export function load(fen) {
  return new Chess(fen.includes(' ') ? fen : `${fen} w - - 0 1`, { skipValidation: true });
}

/** The same position with White to move again, for steps where only the learner moves. */
export function sameSide(chess) {
  const f = chess.fen().split(' ');
  f[1] = 'w';
  f[3] = '-';
  return load(f.join(' '));
}

const uci = (m) => m.from + m.to + (m.promotion || '');

/** The moves that answer a 'move' step, as chess.js moves. */
export function rightMoves(step, chess = load(step.fen)) {
  const all = chess.moves({ verbose: true });
  if (step.ok === 'any') return all;
  if (Array.isArray(step.ok)) return all.filter((m) => step.ok.includes(uci(m)));
  return all.filter((m) => {
    const next = load(chess.fen());
    next.move(m);
    return step.ok === 'mate' ? next.isCheckmate() : next.inCheck();
  });
}

/** The squares to find in a 'tap' step. */
export function tapSquares(step) {
  return step.squares || load(step.fen).moves({ square: step.of, verbose: true }).map((m) => m.to);
}

/**
 * The shortest way to collect the stars of a 'go' step from a position: a list of moves, or null.
 * It looks a few moves deep, which is as far as any lesson goes.
 */
export function shortest(fen, stars, deep = 6) {
  let level = [{ fen, left: stars, path: [] }];
  const seen = new Set();
  for (let d = 0; d < deep; d++) {
    const next = [];
    for (const at of level) {
      const chess = load(at.fen);
      for (const m of chess.moves({ verbose: true })) {
        const after = load(at.fen);
        after.move(m);
        const left = at.left.filter((sq) => sq !== m.to);
        const path = [...at.path, m];
        if (!left.length) return path;
        const now = sameSide(after).fen();
        const key = `${now.split(' ')[0]} ${left.join('')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ fen: now, left, path });
      }
    }
    level = next;
  }
  return null;
}
