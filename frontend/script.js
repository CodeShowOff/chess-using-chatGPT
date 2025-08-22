// script.js (FULL replacement)
// Requires:
// - piece images present (paths used below: pieces/Chess_*.svg)
// - optional sound file at "sounds/move.mp3" (or change path)
// - confetti library (you already included it in index.html)

document.addEventListener("DOMContentLoaded", () => {
  // Invite Opponent:
  const boardDiv = document.getElementById("table-div");
  const undoBtn = document.getElementById("undoBtn");
  const soundBtn = document.getElementById("soundBtn");

  const copyBtn = document.getElementById("copyLinkBtn");

  copyBtn.addEventListener("click", () => {
    const currentUrl = window.location.href;

    // Copy to clipboard
    navigator.clipboard
      .writeText(currentUrl)
      .then(() => {
        alert("Invite link copied!");
      })
      .catch((err) => {
        console.error("Failed to copy: ", err);
      });
  });

  // --- GAME STATE ---
  let moveHistory = [];
  let currentTurn = "white"; // white starts
  let highlightedSquares = [];
  let selectedPiece = null; // {piece,row,col}
  let gameOver = false;
  let promotionPending = null; // stored savedMove when waiting
  let enPassantTarget = null;

  // castling/king/rook moved flags
  let whiteKingMoved = false;
  let blackKingMoved = false;
  let whiteRookA_Moved = false;
  let whiteRookH_Moved = false;
  let blackRookA_Moved = false;
  let blackRookH_Moved = false;

  // player names (bottom = white, top = black)
  let playerWhiteName = "User A";
  let playerBlackName = "User B";

  // --- Realtime / multiplayer variables ---
  const serverUrl = "http://localhost:3000"; // change to your server URL after deploy
  let socket = null;
  let roomId = null;
  let myColor = null; // "white" | "black" | "spectator"

  // helper to read room from URL ?room=abc, or generate one and show it
  function getOrCreateRoomFromUrl() {
    const urlParams = new URLSearchParams(window.location.search);
    let r = urlParams.get("room");
    if (!r) {
      // generate short id and update URL (so you can share it)
      r = Math.random().toString(36).slice(2, 9);
      urlParams.set("room", r);
      const newUrl = `${location.pathname}?${urlParams.toString()}`;
      history.replaceState(null, "", newUrl);
    }
    return r;
  }

  function initSocketConnection() {
    // if already connected, skip
    if (socket) return;
    roomId = getOrCreateRoomFromUrl();
    // using global socket.io (served from server) - the script tag must be present
    socket = io(serverUrl, { transports: ["websocket", "polling"] });

    socket.on("connect", () => {
      console.log("socket connected:", socket.id);
      socket.emit("joinRoom", { roomId });
    });

    socket.on("joined", ({ color }) => {
      myColor = color;
      console.log("Assigned color:", myColor);
      // if black, flip board perspective
      applyPerspective();
      // --- initial render ---
      renderBoard();
    });

    socket.on("roomUpdate", ({ players }) => {
      // players = { white: id|null, black: id|null } - could be used to show presence
      console.log("roomUpdate", players);
    });

    // handle incoming move
    socket.on("move", ({ move, from }) => {
      // ignore moves that originated from myself
      if (!socket) return;
      if (from === socket.id) return;
      console.log("remote move", move);
      applyRemoteMove(move);
    });

    socket.on("nameUpdate", ({ color, name }) => {
      if (color === "white") playerWhiteName = name;
      if (color === "black") playerBlackName = name;
      renderBoard(); // refresh display
    });

    socket.on("undoMove", (lastMove) => {
      if (!lastMove) return;

      // Restore board state using the same logic you already wrote
      board[lastMove.fromRow][lastMove.fromCol] = lastMove.piece;
      board[lastMove.toRow][lastMove.toCol] = lastMove.captured || "";

      if (lastMove.enPassantCapture) {
        board[lastMove.enPassantCapture.row][lastMove.enPassantCapture.col] =
          lastMove.captured;
        board[lastMove.toRow][lastMove.toCol] = "";
      }

      if (lastMove.castling) {
        const { toRow, toCol } = lastMove.castling;
        if (toCol === 6) {
          board[toRow][7] = board[toRow][5];
          board[toRow][5] = "";
        } else if (toCol === 2) {
          board[toRow][0] = board[toRow][3];
          board[toRow][3] = "";
        }
      }

      if (lastMove.promotion) {
        const pawn = lastMove.piece === "P" ? "P" : "p";
        board[lastMove.fromRow][lastMove.fromCol] = pawn;
        board[lastMove.toRow][lastMove.toCol] = lastMove.captured || "";
      }

      if (lastMove.prevFlags) {
        whiteKingMoved = lastMove.prevFlags.whiteKingMoved;
        blackKingMoved = lastMove.prevFlags.blackKingMoved;
        whiteRookA_Moved = lastMove.prevFlags.whiteRookA_Moved;
        whiteRookH_Moved = lastMove.prevFlags.whiteRookH_Moved;
        blackRookA_Moved = lastMove.prevFlags.blackRookA_Moved;
        blackRookH_Moved = lastMove.prevFlags.blackRookH_Moved;
      }

      enPassantTarget = lastMove.prevEnPassant
        ? { ...lastMove.prevEnPassant }
        : null;
      currentTurn = currentTurn === "white" ? "black" : "white";
      gameOver = false;
      promotionPending = null;
      highlightedSquares = [];
      selectedPiece = null;

      renderBoard("Move undone");
    });
  }

  function applyRemoteMove(m) {
    // m must contain fromRow,fromCol,toRow,toCol, piece, optional promotion, enPassantCapture, castling
    // We apply the same board changes as local makeMove/finalizeMove, but *without* broadcasting.
    // NOTE: No validation here — in production, validate on server.

    // clear any selection
    selectedPiece = null;
    highlightedSquares = [];
    promotionPending = null;

    // handle en-passant capture if present
    if (m.enPassantCapture) {
      board[m.enPassantCapture.row][m.enPassantCapture.col] = "";
    }

    // handle castling rook move if present (use castling details consistently)
    if (m.castling) {
      const { fromRow: kFromRow, fromCol: kFromCol, toRow: kToRow, toCol: kToCol } = m.castling;
      if (kToCol === 6) { // king-side
        board[kToRow][5] = board[kToRow][7];
        board[kToRow][7] = "";
      } else if (kToCol === 2) { // queen-side
        board[kToRow][3] = board[kToRow][0];
        board[kToRow][0] = "";
      }
    }

    // move piece (promotion if present)
    board[m.toRow][m.toCol] = m.promotion ? m.promotion : m.piece;
    board[m.fromRow][m.fromCol] = "";

    // synchronize moved flags if provided (so future legal-move checks match)
    if (m.prevFlags) {
      whiteKingMoved = !!m.prevFlags.whiteKingMoved;
      blackKingMoved = !!m.prevFlags.blackKingMoved;
      whiteRookA_Moved = !!m.prevFlags.whiteRookA_Moved;
      whiteRookH_Moved = !!m.prevFlags.whiteRookH_Moved;
      blackRookA_Moved = !!m.prevFlags.blackRookA_Moved;
      blackRookH_Moved = !!m.prevFlags.blackRookH_Moved;
    }

    // restore enPassantTarget snapshot if sender provided previous en-passant (prevEnPassant)
    if (m.prevEnPassant) {
      enPassantTarget = { ...m.prevEnPassant };
    } else {
      enPassantTarget = null;
    }

    // flip turn locally
    currentTurn = (currentTurn === "white") ? "black" : "white";

    // push immutable snapshot into local moveHistory so undo is deterministic
    moveHistory.push(JSON.parse(JSON.stringify(m)));

    // play sound locally if enabled
    if (soundOn) {
      try { moveSound.currentTime = 0; moveSound.play().catch(() => { }); } catch (e) { }
    }

    // re-render board and apply message if present
    if (m.message) {
      renderBoard(m.message);

      if (m.message.startsWith("CHECKMATE")) {
        const winnerName = getNameForColor(currentTurn === "white" ? "black" : "white");
        celebrateWinner(winnerName);
      } else if (m.message.startsWith("STALEMATE")) {
        celebrateDraw();
      }
    } else {
      renderBoard();
    }
  }


  function applyPerspective() {
    // after renderBoard(), call this to flip if this client is black
    const wrapper = document.getElementById("table-div");
    if (!wrapper) return;
    // remove class first
    wrapper.classList.toggle("flipped-board", myColor === "black");
  }

  // sound
  let soundOn = true;
  const moveSound = new Audio("sounds/move.mp3"); // add this file or change path
  moveSound.volume = 0.6;
  if (!soundBtn) {
    console.warn("soundBtn not found in DOM — sound toggle unavailable.");
  } else {
    soundBtn.textContent = soundOn ? "🔊" : "🔇";
  }

  // initial board array (8x8)
  let board = [
    ["r", "n", "b", "q", "k", "b", "n", "r"],
    ["p", "p", "p", "p", "p", "p", "p", "p"],
    ["", "", "", "", "", "", "", ""],
    ["", "", "", "", "", "", "", ""],
    ["", "", "", "", "", "", "", ""],
    ["", "", "", "", "", "", "", ""],
    ["P", "P", "P", "P", "P", "P", "P", "P"],
    ["R", "N", "B", "Q", "K", "B", "N", "R"],
  ];

  // piece -> image mapping (adjust filenames if your assets differ)
  const pieceImages = {
    P: "pieces/Chess_plt45.svg",
    R: "pieces/Chess_rlt45.svg",
    N: "pieces/Chess_nlt45.svg",
    B: "pieces/Chess_blt45.svg",
    Q: "pieces/Chess_qlt45.svg",
    K: "pieces/Chess_klt45.svg",
    p: "pieces/Chess_pdt45.svg",
    r: "pieces/Chess_rdt45.svg",
    n: "pieces/Chess_ndt45.svg",
    b: "pieces/Chess_bdt45.svg",
    q: "pieces/Chess_qdt45.svg",
    k: "pieces/Chess_kdt45.svg",
  };

  // --- Inject minimal CSS for modal and animations so you don't HAVE to change style.css ---
  (function injectCSS() {
    const css = `
    /* Promotion modal */
    #promotion-overlay {
      position: fixed;
      left: 0; top: 0;
      width: 100%; height: 100%;
      display: flex; align-items: center; justify-content: center;
      background: rgba(0,0,0,0.6);
      z-index: 9999;
      backdrop-filter: blur(2px);
    }
    #promotion-box {
      background: linear-gradient(180deg,#1f2937,#111827);
      padding: 16px;
      border-radius: 10px;
      display: flex;
      gap: 12px;
      box-shadow: 0 8px 30px rgba(0,0,0,0.6);
      align-items: center;
    }
    .promo-choice {
      width: 72px; height: 72px;
      display: flex; align-items: center; justify-content: center;
      padding: 6px; border-radius: 8px; border: 2px solid rgba(255,255,255,0.08);
      background: rgba(255,255,255,0.02);
      cursor: pointer;
      transition: transform 140ms ease, box-shadow 140ms ease;
    }
    .promo-choice:hover { transform: translateY(-6px) scale(1.03); box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
    .promo-choice img { width: 56px; height: 56px; display:block; }

    /* Winner message animation */
    .winner-message.animated {
      animation: winner-pop 900ms cubic-bezier(.2,.9,.2,1);
      transform-origin: center;
      text-shadow: 0 6px 20px rgba(0,0,0,0.6);
    }
    @keyframes winner-pop {
      0% { opacity: 0; transform: translateY(-20px) scale(0.85); filter: blur(4px); }
      60% { opacity: 1; transform: translateY(8px) scale(1.05); filter: blur(0); }
      100% { opacity: 1; transform: translateY(0px) scale(1); }
    }

    /* ribbon style for falling ribbons */
    .ribbon {
      position: fixed;
      width: 12px;
      height: 36px;
      z-index: 10002;
      opacity: 0.95;
      transform-origin: center;
      pointer-events: none;
      border-radius: 3px;
    }

    /* strong capture target overlay (client-only)
   Uses a pseudo-element so it's visible even if other square styles exist.
   The piece image is forced above the overlay so it remains visible.
*/
.table-class.capture-target {
  position: relative; /* required for ::after positioning */
  /* optionally give a subtle inner border as well */
  overflow: visible;
}

/* overlay (below piece image) */
.table-class.capture-target::after {
  content: "";
  position: absolute;
  /* inset a bit so the overlay doesn't touch cell edges exactly (adjust if you prefer) */
  top: 6px;
  right: 6px;
  bottom: 6px;
  left: 6px;
  border-radius: 6px;
  background: rgba(224, 19, 19, 0.24); /* translucent red */
  pointer-events: none;
  z-index: 1; /* below piece img which we'll put at z-index:2 */
}

/* ensure chess piece images sit above the overlay */
.table-class img {
  position: relative;
  z-index: 2;
}

    `;
    const s = document.createElement("style");
    s.appendChild(document.createTextNode(css));
    document.head.appendChild(s);
  })();

  // --- RENDERING ---
  function renderBoard(message = "") {
    let html = `<table>`;
    for (let r = 0; r < 8; r++) {
      html += `<tr>`;
      for (let c = 0; c < 8; c++) {
        const isWhite = (r + c) % 2 === 0;
        const squareColor = isWhite ? "color-white" : "";
        const piece = board[r][c];
        const isCaptureTarget = highlightedSquares.some(
          (h) => h.row === r && h.col === c && h.capture
        );
        const highlight = highlightedSquares.some(
          (h) => h.row === r && h.col === c
        )
          ? "highlight"
          : "";
        // determine if this highlighted square is a capture target (client-local)

        const selected =
          selectedPiece && selectedPiece.row === r && selectedPiece.col === c
            ? "selected"
            : "";
        const captureClass = isCaptureTarget ? " capture-target" : "";

        html += `<td class="table-class ${squareColor} ${highlight} ${selected}${captureClass}" data-row="${r}" data-col="${c}">`;

        if (piece) {
          html += `<img src="${pieceImages[piece]}" draggable="true" data-piece="${piece}" data-row="${r}" data-col="${c}">`;
        }
        html += `</td>`;
      }
      html += `</tr>`;
    }
    html += `</table>`;

    if (message) {
      document.getElementById("turn-indicator").textContent = message;
    } else {
      document.getElementById(
        "turn-indicator"
      ).textContent = `Turn: ${currentTurn.toUpperCase()}`;
    }

    let topNameHtml, bottomNameHtml;
    if (myColor === "black") {
      // If I'm black, flip so my name is at bottom
      topNameHtml = `<div id="player-top" class="player-name" data-color="white">${playerWhiteName} (White)</div>`;
      bottomNameHtml = `<div id="player-bottom" class="player-name" data-color="black">${playerBlackName} (Black)</div>`;
    } else {
      // Default: I'm white or spectator
      topNameHtml = `<div id="player-top" class="player-name" data-color="black">${playerBlackName} (Black)</div>`;
      bottomNameHtml = `<div id="player-bottom" class="player-name" data-color="white">${playerWhiteName} (White)</div>`;
    }
    // replace your single assignment with the combined HTML
    // if 'message' variable is used in your renderBoard append it appropriately; this keeps existing message handling
    boardDiv.innerHTML = topNameHtml + html + bottomNameHtml;

    // after DOM insertion attach handlers for names (see function below)
    enableNameEditing();

    // attach drag/click handlers
    enableDrag();
    enableHighlightAndClicks();
    applyPerspective();
  }

  // --- Drag & Drop support ---
  function enableDrag() {
    const imgs = document.querySelectorAll("td img");
    const squares = document.querySelectorAll(".table-class");

    imgs.forEach((img) => {
      img.addEventListener("dragstart", (e) => {
        if (gameOver || promotionPending) {
          e.preventDefault();
          return;
        }

        const piece = e.target.dataset.piece;

        // NEW: block if this client is not allowed to move
        if (myColor && myColor !== currentTurn) {
          e.preventDefault();
          return;
        }

        // allow only same-side dragging
        if (
          (currentTurn === "white" && !isUpper(piece)) ||
          (currentTurn === "black" && isUpper(piece))
        ) {
          e.preventDefault();
          return;
        }

        e.dataTransfer.setData("text/piece", piece);
        e.dataTransfer.setData("text/fromRow", e.target.dataset.row);
        e.dataTransfer.setData("text/fromCol", e.target.dataset.col);
        setTimeout(() => (e.target.style.visibility = "hidden"), 0);
      });
      img.addEventListener(
        "dragend",
        (e) => (e.target.style.visibility = "visible")
      );
    });

    squares.forEach((sq) => {
      sq.addEventListener("dragover", (e) => e.preventDefault());
      sq.addEventListener("drop", (e) => {
        if (gameOver || promotionPending) return;
        e.preventDefault();
        const piece = e.dataTransfer.getData("text/piece");
        if (!piece) return;
        const fromRow = parseInt(e.dataTransfer.getData("text/fromRow"), 10);
        const fromCol = parseInt(e.dataTransfer.getData("text/fromCol"), 10);
        const toRow = parseInt(sq.dataset.row, 10);
        const toCol = parseInt(sq.dataset.col, 10);
        makeMove(piece, fromRow, fromCol, toRow, toCol);
      });
    });
  }

  function enableNameEditing() {
    ["player-top", "player-bottom"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.style.cursor = "pointer";
      el.onclick = () => {
        // inline prompt — change to a nicer UI later if you want
        const color = el.dataset.color === "white" ? "white" : "black";
        const current = getNameForColor(color);
        const newName = prompt(
          `Enter name for ${color === "white" ? "White" : "Black"}:`,
          current
        );
        if (newName !== null && newName.trim() !== "") {
          if (color === "white") playerWhiteName = newName.trim();
          else playerBlackName = newName.trim();
          // after updating local name variables:
          if (socket && roomId) {
            socket.emit("nameUpdate", {
              roomId,
              color,
              name: color === "white" ? playerWhiteName : playerBlackName,
            });
          }

          // re-render so names reflect immediately and future messages use them
          renderBoard();
        }
      };
    });
  }

  // --- Click-to-highlight & click-to-move ---
  function enableHighlightAndClicks() {
    const imgs = document.querySelectorAll("td img");
    const squares = document.querySelectorAll(".table-class");

    imgs.forEach((img) => {
      img.addEventListener("click", (e) => {
        if (gameOver || promotionPending) return;

        const piece = e.target.dataset.piece;
        const row = parseInt(e.target.dataset.row, 10);
        const col = parseInt(e.target.dataset.col, 10);

        // NEW: block clicks if not your turn
        if (myColor && myColor !== currentTurn) return;

        // only if it's that piece's turn
        if (
          (currentTurn === "white" && !isUpper(piece)) ||
          (currentTurn === "black" && isUpper(piece))
        ) {
          return;
        }

        selectedPiece = { piece, row, col };
        highlightedSquares = [];

        // compute legal targets and filter out moves that leave king in check
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            if (isLegalMove(piece, row, col, r, c)) {
              // simulate
              const saved = board[r][c];
              board[r][c] = piece;
              board[row][col] = "";
              const stillCheck = inCheck(currentTurn);
              board[row][col] = piece;
              board[r][c] = saved;
              if (!stillCheck) {
                // determine whether the target square currently contains an opponent piece
                const targetPiece = board[r][c];
                let isCapture = false;
                if (targetPiece) {
                  isCapture =
                    (isUpper(piece) && !isUpper(targetPiece)) ||
                    (!isUpper(piece) && isUpper(targetPiece));
                }
                highlightedSquares.push({ row: r, col: c, capture: isCapture });
              }
            }
          }
        }
        renderBoard();
      });
    });

    // click on square to move or deselect
    squares.forEach((td) => {
      td.addEventListener("click", (e) => {
        if (gameOver || promotionPending) return;
        const row = parseInt(td.dataset.row, 10);
        const col = parseInt(td.dataset.col, 10);

        if (
          selectedPiece &&
          highlightedSquares.some((h) => h.row === row && h.col === col)
        ) {
          makeMove(
            selectedPiece.piece,
            selectedPiece.row,
            selectedPiece.col,
            row,
            col
          );
          selectedPiece = null;
          highlightedSquares = [];
          return;
        }

        // clicked empty/different piece => deselect
        if (!e.target.closest("img")) {
          selectedPiece = null;
          highlightedSquares = [];
          renderBoard();
        }
      });
    });
  }

  // --- Movement (including en-passant, castling, promotion detection) ---
  function makeMove(piece, fromRow, fromCol, toRow, toCol) {
    if (gameOver) return;
    if (!isLegalMove(piece, fromRow, fromCol, toRow, toCol)) {
      renderBoard();
      return;
    }

    // en-passant detection (capture behind)
    let enPassantCapture = null;
    if (piece.toLowerCase() === "p") {
      if (
        enPassantTarget &&
        toRow === enPassantTarget.row &&
        toCol === enPassantTarget.col &&
        board[toRow][toCol] === ""
      ) {
        enPassantCapture = {
          row: enPassantTarget.pawnRow,
          col: enPassantTarget.pawnCol,
        };
      }
    }

    // save move record
    const savedMove = {
      piece,
      fromRow,
      fromCol,
      toRow,
      toCol,
      captured: board[toRow][toCol] || null,
      enPassantCapture,
      castling: null,
      promotion: null,
      prevEnPassant: enPassantTarget ? { ...enPassantTarget } : null,
      prevFlags: {
        whiteKingMoved,
        blackKingMoved,
        whiteRookA_Moved,
        whiteRookH_Moved,
        blackRookA_Moved,
        blackRookH_Moved,
      },
    };

    // perform en-passant capture remove
    if (enPassantCapture) {
      savedMove.captured = board[enPassantCapture.row][enPassantCapture.col];
      board[enPassantCapture.row][enPassantCapture.col] = "";
    }

    // detect castling (king moves two squares horizontally)
    if (piece.toLowerCase() === "k" && Math.abs(toCol - fromCol) === 2) {
      savedMove.castling = { fromRow, fromCol, toRow, toCol };
      // move rook as part of castling
      if (toCol === 6) {
        // king-side
        board[toRow][5] = board[toRow][7];
        board[toRow][7] = "";
      } else if (toCol === 2) {
        // queen-side
        board[toRow][3] = board[toRow][0];
        board[toRow][0] = "";
      }
    }

    // move piece
    board[toRow][toCol] = piece;
    board[fromRow][fromCol] = "";

    // update moved flags
    if (piece === "K") whiteKingMoved = true;
    if (piece === "k") blackKingMoved = true;
    if (piece === "R" && fromRow === 7 && fromCol === 0)
      whiteRookA_Moved = true;
    if (piece === "R" && fromRow === 7 && fromCol === 7)
      whiteRookH_Moved = true;
    if (piece === "r" && fromRow === 0 && fromCol === 0)
      blackRookA_Moved = true;
    if (piece === "r" && fromRow === 0 && fromCol === 7)
      blackRookH_Moved = true;

    // update enPassantTarget if pawn moved two
    enPassantTarget = null;
    if (piece.toLowerCase() === "p" && Math.abs(fromRow - toRow) === 2) {
      enPassantTarget = {
        row: (fromRow + toRow) / 2,
        col: toCol,
        pawnRow: toRow,
        pawnCol: toCol,
        color: isUpper(piece) ? "white" : "black",
      };
    }

    // Pawn promotion: pause and show modal if pawn reached last rank
    if (piece === "P" && toRow === 0) {
      promotionPending = savedMove;
      renderBoard();
      showPromotionModal("white");
      return;
    } else if (piece === "p" && toRow === 7) {
      promotionPending = savedMove;
      renderBoard();
      showPromotionModal("black");
      return;
    }

    // finalize move
    finalizeMove(savedMove);
  }

  // finalize (push history, switch turn, sound, checkmate detection)
  function finalizeMove(savedMove, promotedPiece = null) {
    if (promotedPiece) {
      // replace pawn with chosen piece
      const promoted =
        promotedPiece === promotedPiece.toUpperCase()
          ? promotedPiece
          : promotedPiece.toLowerCase();
      board[savedMove.toRow][savedMove.toCol] = promoted;
      savedMove.promotion = promoted;
    }

    
    moveHistory.push(JSON.parse(JSON.stringify(savedMove)));


    // NEXT TURN is the side to move *after* this move
    const nextTurn = currentTurn === "white" ? "black" : "white";

    // build message for the state *after* the move (i.e. does nextTurn have check/checkmate)
    let message = "";
    if (inCheck(nextTurn)) {
      if (isCheckmate(nextTurn)) {
        gameOver = true;
        const winnerName = getNameForColor(
          nextTurn === "white" ? "black" : "white"
        );
        message = `CHECKMATE! ${winnerName} wins!`;
      } else {
        message = `${nextTurn.toUpperCase()} is in CHECK!`;
      }
    } else if (isStalemate(nextTurn)) {
      gameOver = true;
      message = "STALEMATE! It's a draw.";
    }

    // send move + message to other clients
    if (socket && roomId) {
      socket.emit("move", {
        roomId,
        move: {
          piece: savedMove.piece,
          fromRow: savedMove.fromRow,
          fromCol: savedMove.fromCol,
          toRow: savedMove.toRow,
          toCol: savedMove.toCol,
          promotion: savedMove.promotion || null,
          enPassantCapture: savedMove.enPassantCapture || null,
          castling: savedMove.castling || null,
          captured: savedMove.captured || null,
          prevFlags: savedMove.prevFlags || null,
          prevEnPassant: savedMove.prevEnPassant || null,
          message
        }
      });
    }


    // flip local turn now
    currentTurn = nextTurn;

    // play move sound
    if (soundOn) {
      try {
        moveSound.currentTime = 0;
        moveSound.play().catch(() => { });
      } catch (e) { }
    }

    // clear selection/highlight/pending
    highlightedSquares = [];
    selectedPiece = null;
    promotionPending = null;

    // render & celebrations based on the same `message` we sent
    if (message.startsWith("CHECKMATE")) {
      const winnerName = getNameForColor(
        currentTurn === "white" ? "black" : "white"
      );
      renderBoard(message);
      celebrateWinner(winnerName);
      return;
    } else if (message.startsWith("STALEMATE")) {
      renderBoard(message);
      celebrateDraw();
      return;
    } else if (message) {
      renderBoard(message);
    } else {
      renderBoard();
    }
  }

  // --- Promotion modal (icons) ---
  function showPromotionModal(color) {
    // build overlay if not exist
    let overlay = document.getElementById("promotion-overlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "promotion-overlay";

      const box = document.createElement("div");
      box.id = "promotion-box";

      // choices order: Q R B N
      const choices = ["Q", "R", "B", "N"];
      choices.forEach((ch) => {
        const btn = document.createElement("button");
        btn.className = "promo-choice";
        // choose appropriate piece char based on color
        const pieceChar = color === "white" ? ch : ch.toLowerCase();
        const img = document.createElement("img");
        img.src = pieceImages[pieceChar];
        img.alt = ch;
        btn.appendChild(img);

        btn.addEventListener("click", () => {
          onPromotionChosen(pieceChar);
        });

        box.appendChild(btn);
      });

      // add a small cancel button so user can revert (optional)
      const cancel = document.createElement("button");
      cancel.textContent = "Cancel";
      cancel.style.marginLeft = "8px";
      cancel.style.padding = "8px 10px";
      cancel.style.borderRadius = "6px";
      cancel.addEventListener("click", () => {
        // hide overlay and cancel promotion: restore pawn to from-square and the to-square capture if any
        if (promotionPending) {
          // undo the provisional placement
          board[promotionPending.fromRow][promotionPending.fromCol] =
            promotionPending.piece;
          board[promotionPending.toRow][promotionPending.toCol] =
            promotionPending.captured || "";
          promotionPending = null;
          renderBoard();
        }
        overlay.style.display = "none";
      });

      overlay.appendChild(box);
      overlay.appendChild(cancel);
      document.body.appendChild(overlay);
    }

    overlay.style.display = "flex";
  }

  function onPromotionChosen(pieceChar) {
    const overlay = document.getElementById("promotion-overlay");
    if (overlay) overlay.style.display = "none";
    if (!promotionPending) return;

    // set promotion on the saved move (do not push here — finalizeMove will push)
    promotionPending.promotion = pieceChar;
    // place the piece visually (finalizeMove also sets it if promotedPiece passed)
    board[promotionPending.toRow][promotionPending.toCol] = pieceChar;

    // reuse finalizeMove to handle history push, message creation, emit, rendering, etc.
    finalizeMove(promotionPending, pieceChar);
  }

  // --- Rules helpers: isLegalMove, inCheck, checkmate, stalemate, pathClear, etc. ---
  function isUpper(piece) {
    return piece === piece.toUpperCase();
  }

  function isLegalMove(
    piece,
    fromRow,
    fromCol,
    toRow,
    toCol,
    allowCheckTest = false
  ) {
    if (fromRow === toRow && fromCol === toCol) return false;
    if (toRow < 0 || toRow > 7 || toCol < 0 || toCol > 7) return false;

    const dx = toCol - fromCol;
    const dy = toRow - fromRow;
    const target = board[toRow][toCol];

    // can't capture own piece
    if (target && isUpper(piece) === isUpper(target)) return false;

    switch (piece.toLowerCase()) {
      case "p": {
        if (isUpper(piece)) {
          // white moves up (decreasing row)
          if (dx === 0 && dy === -1 && !target) return true;
          if (
            fromRow === 6 &&
            dx === 0 &&
            dy === -2 &&
            !target &&
            !board[5][fromCol]
          )
            return true;
          if (Math.abs(dx) === 1 && dy === -1 && target && !isUpper(target))
            return true;
          // en passant capture possibility
          if (
            Math.abs(dx) === 1 &&
            dy === -1 &&
            !target &&
            enPassantTarget &&
            enPassantTarget.row === toRow &&
            enPassantTarget.col === toCol &&
            enPassantTarget.color === "black"
          )
            return true;
        } else {
          // black moves down
          if (dx === 0 && dy === 1 && !target) return true;
          if (
            fromRow === 1 &&
            dx === 0 &&
            dy === 2 &&
            !target &&
            !board[2][fromCol]
          )
            return true;
          if (Math.abs(dx) === 1 && dy === 1 && target && isUpper(target))
            return true;
          if (
            Math.abs(dx) === 1 &&
            dy === 1 &&
            !target &&
            enPassantTarget &&
            enPassantTarget.row === toRow &&
            enPassantTarget.col === toCol &&
            enPassantTarget.color === "white"
          )
            return true;
        }
        return false;
      }

      case "r":
        if (dx === 0 || dy === 0)
          return pathClear(fromRow, fromCol, toRow, toCol);
        return false;

      case "n":
        return (
          (Math.abs(dx) === 2 && Math.abs(dy) === 1) ||
          (Math.abs(dx) === 1 && Math.abs(dy) === 2)
        );

      case "b":
        if (Math.abs(dx) === Math.abs(dy))
          return pathClear(fromRow, fromCol, toRow, toCol);
        return false;

      case "q":
        if (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))
          return pathClear(fromRow, fromCol, toRow, toCol);
        return false;

      case "k": {
        // single-square
        if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) return true;

        // castling: two-square horizontal king move
        if (dy === 0 && Math.abs(dx) === 2) {
          const isWhiteKing = piece === "K";
          // king must not have moved
          if (isWhiteKing && whiteKingMoved) return false;
          if (!isWhiteKing && blackKingMoved) return false;
          // can't castle out of check
          if (!allowCheckTest) {
            if (inCheck(isWhiteKing ? "white" : "black")) return false;
          }
          // king-side
          if (dx === 2) {
            const rookCol = 7;
            const step1 = fromCol + 1;
            const step2 = fromCol + 2;
            const rook = board[fromRow][rookCol];
            if (!rook || rook.toLowerCase() !== "r") return false;
            if (isWhiteKing && whiteRookH_Moved) return false;
            if (!isWhiteKing && blackRookH_Moved) return false;
            if (board[fromRow][step1] || board[fromRow][step2]) return false;
            if (!allowCheckTest) {
              if (
                squareAttacked(fromRow, step1, isWhiteKing ? "white" : "black")
              )
                return false;
              if (
                squareAttacked(fromRow, step2, isWhiteKing ? "white" : "black")
              )
                return false;
            }
            return true;
          }
          // queen-side
          if (dx === -2) {
            const rookCol = 0;
            const step1 = fromCol - 1;
            const step2 = fromCol - 2;
            const step3 = fromCol - 3;
            const rook = board[fromRow][rookCol];
            if (!rook || rook.toLowerCase() !== "r") return false;
            if (isWhiteKing && whiteRookA_Moved) return false;
            if (!isWhiteKing && blackRookA_Moved) return false;
            if (
              board[fromRow][step1] ||
              board[fromRow][step2] ||
              board[fromRow][step3]
            )
              return false;
            if (!allowCheckTest) {
              if (
                squareAttacked(fromRow, step1, isWhiteKing ? "white" : "black")
              )
                return false;
              if (
                squareAttacked(fromRow, step2, isWhiteKing ? "white" : "black")
              )
                return false;
            }
            return true;
          }
        }
        return false;
      }

      default:
        return false;
    }
  }

  function pathClear(fromRow, fromCol, toRow, toCol) {
    const stepRow = Math.sign(toRow - fromRow);
    const stepCol = Math.sign(toCol - fromCol);
    let r = fromRow + stepRow,
      c = fromCol + stepCol;
    while (r !== toRow || c !== toCol) {
      if (board[r][c]) return false;
      r += stepRow;
      c += stepCol;
    }
    return true;
  }

  function squareAttacked(row, col, occupantColor) {
    const attacker = occupantColor === "white" ? "black" : "white";
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (!piece) continue;
        if (
          (attacker === "white" && isUpper(piece)) ||
          (attacker === "black" && !isUpper(piece))
        ) {
          if (isLegalMove(piece, r, c, row, col, true)) return true;
        }
      }
    }
    return false;
  }

  function inCheck(side) {
    const king = side === "white" ? "K" : "k";
    let kr, kc;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (board[r][c] === king) {
          kr = r;
          kc = c;
          break;
        }
      }
    }
    if (kr === undefined) return false;
    return squareAttacked(kr, kc, side);
  }

  function noLegalMoves(side) {
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (!piece) continue;
        if (
          (side === "white" && isUpper(piece)) ||
          (side === "black" && !isUpper(piece))
        ) {
          for (let rr = 0; rr < 8; rr++) {
            for (let cc = 0; cc < 8; cc++) {
              if (isLegalMove(piece, r, c, rr, cc)) {
                const saved = board[rr][cc];
                board[rr][cc] = piece;
                board[r][c] = "";
                const stillCheck = inCheck(side);
                board[r][c] = piece;
                board[rr][cc] = saved;
                if (!stillCheck) return false;
              }
            }
          }
        }
      }
    }
    return true;
  }

  function isCheckmate(side) {
    if (!inCheck(side)) return false;
    return noLegalMoves(side);
  }
  function isStalemate(side) {
    if (inCheck(side)) return false;
    return noLegalMoves(side);
  }

  // --- Undo support (restores only last move; handles basic special moves) ---
  undoBtn.addEventListener("click", () => {
    if (socket) {
      socket.emit("undoRequest");
    }
  });

  // --- Sound toggle ---
  if (soundBtn) {
    soundBtn.addEventListener("click", () => {
      soundOn = !soundOn;
      soundBtn.textContent = soundOn ? "🔊" : "🔇";
    });
  }

  // --- Celebrations: confetti + ribbon DOM + winner message animation ---
  function celebrateWinner(winnerText) {
    sprayConfetti();
    createFallingRibbons(24);
    // ensure the winner message element gets animation class (renderBoard added 'animated' class)
    // also briefly pulse the page title
    const title = document.getElementById("boardTitle");
    if (title) {
      title.animate(
        [
          { transform: "scale(1)" },
          { transform: "scale(1.06)" },
          { transform: "scale(1)" },
        ],
        { duration: 1000, easing: "ease-out" }
      );
    }
  }

  function celebrateDraw() {
    sprayConfetti();
    createFallingRibbons(16);
  }

  function sprayConfetti() {
    try {
      // a few directional bursts for color variety
      confetti({ particleCount: 120, spread: 90, origin: { x: 0.2, y: 0.1 } });
      confetti({ particleCount: 90, spread: 110, origin: { x: 0.8, y: 0.1 } });
      confetti({ particleCount: 70, spread: 140, origin: { x: 0.5, y: 0 } });
    } catch (e) {
      console.warn("confetti library not present or errored", e);
    }
  }

  function getNameForColor(color) {
    return color === "white" ? playerWhiteName : playerBlackName;
  }

  function createFallingRibbons(count = 16) {
    const colors = [
      "#E91E63",
      "#FFC107",
      "#4CAF50",
      "#2196F3",
      "#9C27B0",
      "#FF5722",
    ];
    const w = window.innerWidth;
    for (let i = 0; i < count; i++) {
      const ribbon = document.createElement("div");
      ribbon.className = "ribbon";
      ribbon.style.left = `${Math.random() * w}px`;
      ribbon.style.top = `${-(Math.random() * 200 + 50)}px`;
      ribbon.style.background =
        colors[Math.floor(Math.random() * colors.length)];
      ribbon.style.width = `${8 + Math.random() * 10}px`;
      ribbon.style.height = `${30 + Math.random() * 50}px`;
      ribbon.style.opacity = 0.95;
      // random rotation and animation
      const rotate = Math.random() * 360;
      ribbon.style.transform = `rotate(${rotate}deg)`;
      ribbon.style.transition = `transform ${4 + Math.random() * 3
        }s linear, top ${4 + Math.random() * 3}s linear, left ${3 + Math.random() * 3
        }s linear, opacity 1s linear`;
      document.body.appendChild(ribbon);

      // animate drop a bit delayed
      setTimeout(() => {
        ribbon.style.top = `${window.innerHeight + 200}px`;
        ribbon.style.left = `${Math.random() * w}px`;
        ribbon.style.transform = `rotate(${rotate + (Math.random() * 360 - 180)
          }deg)`;
        ribbon.style.opacity = 0.92;
      }, 50 + i * 80);

      // remove after animation
      setTimeout(() => {
        ribbon.style.opacity = 0;
        setTimeout(() => ribbon.remove(), 1000);
      }, 4500 + Math.random() * 1500);
    }
  }

  // --- Utilities & helpers already implemented above used by rules ---
  // (isUpper inlined above)

  initSocketConnection();
});
