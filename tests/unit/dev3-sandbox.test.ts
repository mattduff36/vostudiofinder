/** @jest-environment node */
import { createHmac } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import { db } from '@/lib/db';
import { checkSandbox } from '@/lib/dev3';
import { verifyReviewLogin } from '@/lib/dev3-login';
import { sendEmail } from '@/lib/email/email-service';
import { freezeTemplateSender } from '@/lib/email/template-store';
import { resolvedEmailTemplateSchema } from '@/lib/email/template-contract';
import { submitFrozenEmail } from '@/lib/email/campaign-provider';

jest.unmock('@/lib/email/email-service');
jest.mock('@/lib/db', () => ({db:{$queryRaw:jest.fn()}}));
const original = process.env;
const origin = 'https://vostudiofinder-git-dev-3-mpdees-projects.vercel.app';
beforeEach(() => {
  process.env = {...original, VERCEL_ENV:'preview', VSF_PREVIEW_BRANCH:'dev-3', VSF_SANDBOX:'1',
    VSF_REVIEW_READ_ONLY:'0',NEXT_PUBLIC_REVIEW_BUILD:'1',VSF_DB_HOST:'isolated.invalid',
    DATABASE_URL:'postgresql://sandbox_vsf_dev3_261226@isolated.invalid/vsf_dev3_261226',
    VSF_LOGIN_KEY:'fixture', NEXTAUTH_SECRET:'fixture', NEXTAUTH_URL:origin,
    STRIPE_SECRET_KEY:'sk_test_fixture', NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:'pk_test_fixture',
    RESEND_API_KEY:'', CLOUDINARY_API_SECRET:'', SENTRY_AUTH_TOKEN:''};
});
afterEach(()=>{process.env=original;jest.clearAllMocks()});
it.each(['VERCEL_ENV','VSF_PREVIEW_BRANCH','VSF_DB_HOST','DATABASE_URL','STRIPE_SECRET_KEY','NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY','RESEND_API_KEY','CLOUDINARY_API_SECRET','NEXTAUTH_URL'])('rejects incorrect %s', key=>{
  checkSandbox();process.env[key]='unsafe';expect(checkSandbox).toThrow();
});
it('binds login to an active verified admin and original identity',async()=>{
  const admin={id:'review',email:'review@example.invalid',role:'ADMIN',status:'ACTIVE',email_verified:true};
  const salt=await bcrypt.genSalt(4);
  const password=crypto.randomUUID();
  const hash=await bcrypt.hash(password,salt);
  const tag=createHmac('sha256','fixture').update(JSON.stringify([admin.id,admin.email,hash])).digest('hex');
  (db.$queryRaw as jest.Mock).mockResolvedValue([{salt,tag}]);
  expect(await verifyReviewLogin(admin,password)).toBe(true);
  expect(await verifyReviewLogin(admin,'wrong')).toBe(false);
  for(const change of [{id:'other'},{email:'other@example.invalid'},{role:'USER'},{status:'SUSPENDED'},{email_verified:null}])
    expect(await verifyReviewLogin({...admin,...change},password)).toBe(false);
});
it('captures both mail paths locally',async()=>{
  (db.$queryRaw as jest.Mock).mockResolvedValue([{id:'local'}]);
  const payload={from:'test@example.com',to:'reader@example.com',subject:'Test',html:'<p>Test</p>'};
  expect(await sendEmail(payload)).toEqual({success:true,resendId:'local'});
  expect(await submitFrozenEmail(payload,'fixture')).toEqual({status:'accepted',id:'local'});
  expect(db.$queryRaw).toHaveBeenCalledTimes(2);
});
it('requires app authentication and same origin, with external hooks closed',async()=>{
  const post=(path:string,source=origin)=>proxy(new NextRequest(origin+path,{method:'POST',headers:{origin:source}}));
  expect((await post('/api/admin/create-studio')).status).toBe(401);
  expect((await post('/api/admin/faq','https://example.org')).status).toBe(403);
  for(const path of ['/api/stripe/webhook','/api/webhooks/resend','/api/cron/process-email-campaigns','/api/auth/register','/api/admin/sync-sentry'])
    expect((await post(path)).status).toBe(403);
});

it('validates the captured sender before queueing a campaign',()=>{
  const t=resolvedEmailTemplateSchema.parse({key:'test-mail',name:'Test',subject:'Check',heading:'Hello',
    bodyParagraphs:['Review'],layout:'STANDARD',isMarketing:true,isSystem:false,variableSchema:{},revision:1});
  process.env.RESEND_FROM_EMAIL='Preview <preview@example.invalid>';
  expect(()=>freezeTemplateSender(t)).toThrow();
  process.env.RESEND_FROM_EMAIL='preview@example.invalid';
  process.env.RESEND_REPLY_TO_EMAIL='review@example.invalid';
  expect(freezeTemplateSender(t).fromEmail).toBe('preview@example.invalid');
});
