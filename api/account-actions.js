import inquiryHandler from './_inquiry-route.js';
import balanceHandler from './_balance-route.js';
import balancePaymentHandler from './_balance-payment-route.js';
import feedbackHandler from './_feedback-route.js';
import rechargesHandler from './_recharges-route.js';
import appContentHandler from './_app-content-route.js';
import accountDeleteHandler from './_account-delete-route.js';
import analyticsHandler from './_analytics-route.js';
import membershipsHandler from './_memberships-route.js';
import appleAuthHandler from './_apple-auth-route.js';
import appleIAPHandler from './_apple-iap-route.js';
import newsSubmissionsHandler from './_news-submissions-route.js';
import newsCommentsHandler from './_news-comments-route.js';
import supportHandler from './_support-route.js';
import wechatSupportHandler from './_wechat-support-route.js';
import agentOpsHandler from './_agent-ops-route.js';
import roadkindReportsHandler from './_roadkind-reports-route.js';

export default async function handler(req, res) {
  const route = String(req.query?.route || new URL(req.url || '/', 'https://wonderadlab.com').searchParams.get('route') || '');
  if (route === 'inquiry') return inquiryHandler(req, res);
  if (route === 'balance') return balanceHandler(req, res);
  if (route === 'balance-payment') return balancePaymentHandler(req, res);
  if (route === 'feedback') return feedbackHandler(req, res);
  if (route === 'recharges') return rechargesHandler(req, res);
  if (route === 'app-content') return appContentHandler(req, res);
  if (route === 'account-delete') return accountDeleteHandler(req, res);
  if (route === 'analytics') return analyticsHandler(req, res);
  if (route === 'memberships') return membershipsHandler(req, res);
  if (route === 'apple-auth') return appleAuthHandler(req, res);
  if (route === 'apple-iap') return appleIAPHandler(req, res);
  if (route === 'news-submissions') return newsSubmissionsHandler(req, res);
  if (route === 'news-comments') return newsCommentsHandler(req, res);
  if (route === 'support') return supportHandler(req, res);
  if (route === 'wechat-support') return wechatSupportHandler(req, res);
  if (route === 'agent-ops') return agentOpsHandler(req, res);
  if (route === 'roadkind-reports') return roadkindReportsHandler(req, res);
  return res.status(404).json({ error: 'Unknown account action' });
}
