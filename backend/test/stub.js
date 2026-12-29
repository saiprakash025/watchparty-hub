// Replaces the database calls so tests need no MongoDB.
const B='../';
const mongoose=require('mongoose');
mongoose.connect=async()=>{};
const User=require(B+'src/models/User'),Room=require(B+'src/models/Room'),RS=require(B+'src/models/RoomState');
const ids={host:'a'.repeat(24),guest:'b'.repeat(24),pub:'c'.repeat(24),priv:'d'.repeat(24)};
const users={[ids.host]:'host',[ids.guest]:'guest'};
User.findById=(id)=>({select:async()=>users[id]?{_id:id,username:users[id],avatarColor:'#000'}:null});
User.findOne=async()=>null;
const rooms={[ids.pub]:{_id:ids.pub,isPrivate:false,host:ids.host,members:[ids.host],name:'P',code:'AAAAA'},
 [ids.priv]:{_id:ids.priv,isPrivate:true,host:ids.host,members:[ids.host],name:'S',code:'BBBBB',save:async()=>{}}};
Room.findById=async(id)=>rooms[id]||null;
Room.findOne=async()=>rooms[ids.priv];
RS.findOne=async()=>null; RS.findOneAndUpdate=async()=>{};
