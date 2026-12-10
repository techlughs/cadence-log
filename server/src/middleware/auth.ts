import type { NextFunction, Request, Response } from "express";
import jwt from 'jsonwebtoken';

export interface AuthPayload {
    memberId: string;
    teamId: string;
    email: string;
    name: string;
}

export interface AuthenticatedRequest extends Request {
    auth?: AuthPayload;
}

export function signToken(payload: AuthPayload): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error('JWT_SECRET is not configured');
    }
    return jwt.sign(payload, secret, { expiresIn: '7d'});
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void{
    const header = req.headers.authorization;
    if(!header || !header.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Missing authorization token' });
        return;
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
        res.status(500).json({ error: 'Server auth configuration'});
        return;
    }

    const token = header.slice('Bearer '.length);
    try {
        const decoded = jwt.verify(token, secret) as AuthPayload;
        req.auth = decoded;
        next()
    } catch {
        res.status(401).json({ error: 'Invalid or expired token' });
    }
}