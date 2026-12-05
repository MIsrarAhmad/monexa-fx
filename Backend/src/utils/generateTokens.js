// src/utils/generateTokens.js
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';

const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '30d',
    jwtid: randomUUID(),
  });
};

export default generateToken; // <-- Make sure 'default' is exported here