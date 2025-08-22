// server.js
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
let moveHistory = []; // keep track of all moves



const app = express();
app.use(cors());
app.get("/", (req, res) => res.send("Chess backend running"));

const httpServer = http.createServer(app);
const io = new Server(httpServer, {
    cors: { origin: "*" }
});

// room -> { sockets: [id,...], players: {white: id|null, black: id|null} }
const rooms = {};

io.on("connection", socket => {
    console.log("conn", socket.id);

    socket.on("joinRoom", ({ roomId }) => {
        if (!roomId) return;
        socket.join(roomId);

        if (!rooms[roomId]) {
            rooms[roomId] = { players: { white: null, black: null }, sockets: [], moveHistory: [] };
        }
        rooms[roomId].sockets.push(socket.id);

        // assign color
        let assigned = "spectator";
        if (!rooms[roomId].players.white) {
            rooms[roomId].players.white = socket.id;
            assigned = "white";
        } else if (!rooms[roomId].players.black) {
            rooms[roomId].players.black = socket.id;
            assigned = "black";
        } else {
            assigned = "spectator";
        }

        socket.data.roomId = roomId;
        socket.data.color = assigned;

        // tell this client what color they are and current occupants
        socket.emit("joined", { color: assigned });

        // inform others who joined/left
        io.to(roomId).emit("roomUpdate", {
            players: rooms[roomId].players
        });

        console.log(`${socket.id} joined ${roomId} as ${assigned}`);
    });

    socket.on("move", ({ roomId, move }) => {
        if (!rooms[roomId]) return;

        const stored = JSON.parse(JSON.stringify(move));
        rooms[roomId].moveHistory.push(stored);
        socket.to(roomId).emit("move", { move: stored, from: socket.id });

    });

    socket.on("nameUpdate", ({ roomId, color, name }) => {
        // forward name updates to room so everyone sees names
        io.to(roomId).emit("nameUpdate", { color, name });
    });

    socket.on("undoRequest", () => {
        const roomId = socket.data.roomId;
        if (!roomId || !rooms[roomId]) return;

        const history = rooms[roomId].moveHistory;
        if (history.length === 0) return;

        const lastMove = history.pop();

        // Broadcast to everyone (including the requester)
        io.to(roomId).emit("undoMove", lastMove);
    });


    socket.on("disconnect", () => {
        const roomId = socket.data.roomId;
        if (!roomId || !rooms[roomId]) return;
        // remove socket
        rooms[roomId].sockets = rooms[roomId].sockets.filter(id => id !== socket.id);
        if (rooms[roomId].players.white === socket.id) rooms[roomId].players.white = null;
        if (rooms[roomId].players.black === socket.id) rooms[roomId].players.black = null;

        io.to(roomId).emit("roomUpdate", { players: rooms[roomId].players });

        // optional: delete empty room
        if (rooms[roomId].sockets.length === 0) delete rooms[roomId];

        console.log("disconnect", socket.id);
    });
});

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => console.log("listening", PORT));
