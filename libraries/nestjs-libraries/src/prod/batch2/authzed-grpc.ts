import {
  Client,
  credentials,
  Metadata,
  MethodDefinition,
  ChannelCredentials,
} from '@grpc/grpc-js';
import { parse, Type } from 'protobufjs';
import { createHash } from 'node:crypto';
import { ProdDomainError } from '../batch1/batch1.repository';
import type { CreateRebacCheckInput } from './r12_f09_rebac_tenant_isolation.service';

// Wire subset of authzed.api.v1.PermissionsService.CheckPermission.
// Use the strongest consistency setting even on retries and after revocation.
const { root } = parse(`
 syntax="proto3";
 package authzed.api.v1;
 message Reference { string object_type=1; string object_id=2; }
 message Subject { Reference object=1; }
 message Consistency { bool fully_consistent=4; }
 message ZedToken { string token=1; }
 message CheckPermissionRequest {
   Consistency consistency=1; Reference resource=2; string permission=3; Subject subject=4;
 }
 message CheckPermissionResponse { ZedToken checked_at=1; int32 permissionship=2; }
`);
interface Reference {
  objectType: string;
  objectId: string;
}
export interface CheckRequest {
  consistency: { fullyConsistent: boolean };
  resource: Reference;
  subject: { object: Reference };
  permission: string;
}
export interface CheckResponse {
  checkedAt?: { token: string };
  permissionship: number;
}
function codec<T extends object>(type: Type) {
  return {
    encode: (message: T) =>
      Buffer.from(type.encode(type.create(message)).finish()),
    decode: (wire: Buffer) => type.toObject(type.decode(wire)) as T,
  };
}
const input = codec<CheckRequest>(
  root.lookupType('authzed.api.v1.CheckPermissionRequest')
);
const output = codec<CheckResponse>(
  root.lookupType('authzed.api.v1.CheckPermissionResponse')
);
export const checkPermission: MethodDefinition<CheckRequest, CheckResponse> = {
  path: '/authzed.api.v1.PermissionsService/CheckPermission',
  requestStream: false,
  responseStream: false,
  requestSerialize: input.encode,
  requestDeserialize: input.decode,
  responseSerialize: output.encode,
  responseDeserialize: output.decode,
};
export function scopedReference(tenant: string, id: string) {
  return createHash('sha256')
    .update(JSON.stringify([tenant, id]))
    .digest('hex');
}

export class AuthzedGrpc {
  private channel?: Client;
  constructor(
    private readonly endpoint = process.env.POSTIS_AUTHZED_GRPC_ENDPOINT,
    private readonly credential?: ChannelCredentials
  ) {}
  close() {
    this.channel?.close();
    this.channel = undefined;
  }
  async check(tenant: string, query: CreateRebacCheckInput) {
    const token = process.env.POSTIS_AUTHZED_TOKEN;
    if (!/^[a-z][a-z0-9_]{1,62}[a-z0-9]$/.test(query.objectType))
      throw new ProdDomainError(400, 'INVALID_TYPE', 'Invalid object type');
    try {
      if (
        !this.endpoint ||
        !/^([a-zA-Z0-9.-]+):[0-9]{1,5}$/.test(this.endpoint) ||
        !token?.trim()
      )
        throw new Error();
      this.channel ??= new Client(
        this.endpoint,
        this.credential ?? credentials.createSsl(),
        { 'grpc.max_receive_message_length': 65536 }
      );
      const channel = this.channel;
      const metadata = new Metadata();
      metadata.set('authorization', 'Bearer ' + token);
      const request: CheckRequest = {
        consistency: { fullyConsistent: true },
        resource: {
          objectType: query.objectType,
          objectId: scopedReference(tenant, query.objectId),
        },
        permission: query.relation,
        subject: {
          object: {
            objectType: 'user',
            objectId: scopedReference(tenant, query.subject),
          },
        },
      };
      const reply = await new Promise<CheckResponse>((resolve, reject) => {
        channel.makeUnaryRequest(
          checkPermission.path,
          checkPermission.requestSerialize,
          checkPermission.responseDeserialize,
          request,
          metadata,
          { deadline: Date.now() + 1500 },
          (err, result) => {
            if (err || !result) reject(err ?? new Error());
            else resolve(result);
          }
        );
      });
      const zedToken = reply.checkedAt?.token;
      // Conditional permissions require caveat context that this API does not accept.
      if (!zedToken?.trim() || ![1, 2].includes(reply.permissionship))
        throw new Error();
      return { allowed: reply.permissionship === 2, zedToken };
    } catch {
      throw new ProdDomainError(
        503,
        'AUTHZED_UNAVAILABLE',
        'Permission could not be verified'
      );
    }
  }
}
