-- PrintOk schema for Cloudflare D1 (SQLite), matching prisma/schema.prisma.
-- Every timestamp is written by the application; the defaults exist for hand-run SQL.

CREATE TABLE "Shop" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "ownerEmail" TEXT NOT NULL,
    "upiId" TEXT,
    "bankAccountNumber" TEXT,
    "bankIfsc" TEXT,
    "payoutStatus" TEXT NOT NULL DEFAULT 'active',
    "contactPhone" TEXT,
    "addressStreet1" TEXT,
    "addressStreet2" TEXT,
    "addressCity" TEXT,
    "addressState" TEXT,
    "addressPostalCode" TEXT,
    "addressCountry" TEXT DEFAULT 'IN',
    "gstin" TEXT,
    "planTier" TEXT NOT NULL DEFAULT 'free',
    "commissionBps" INTEGER NOT NULL DEFAULT 200,
    "planStatus" TEXT NOT NULL DEFAULT 'active',
    "razorpaySubscriptionId" TEXT,
    "razorpayAccountId" TEXT,
    "razorpayAccountStatus" TEXT NOT NULL DEFAULT 'not_linked',
    "razorpayLinkedAt" DATETIME,
    "razorpayAccountError" TEXT,
    "razorpayStakeholderId" TEXT,
    "razorpayProductId" TEXT,
    "razorpayAccountRequirements" JSONB,
    "razorpayStatusUpdatedAt" DATETIME,
    "archivedAt" DATETIME,
    "archivedBy" TEXT,
    "archiveReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))
);

CREATE TABLE "ShopPricing" (
    "shopId" TEXT NOT NULL PRIMARY KEY,
    "bwSinglePerPageCents" INTEGER NOT NULL DEFAULT 200,
    "bwDuplexPerPageCents" INTEGER NOT NULL DEFAULT 150,
    "colorSinglePerPageCents" INTEGER NOT NULL DEFAULT 1000,
    "colorDuplexPerPageCents" INTEGER NOT NULL DEFAULT 800,
    "a3Multiplier" REAL NOT NULL DEFAULT 2.0,
    "bulkDiscountThreshold" INTEGER NOT NULL DEFAULT 50,
    "bulkDiscountPercent" INTEGER NOT NULL DEFAULT 10,
    "bulkEnabled" BOOLEAN NOT NULL DEFAULT false,
    "bulkThresholdCents" INTEGER NOT NULL DEFAULT 10000,
    "additionalCopyEnabled" BOOLEAN NOT NULL DEFAULT false,
    "enableSeparatorPage" BOOLEAN NOT NULL DEFAULT false,
    "separatorMinPages" INTEGER NOT NULL DEFAULT 5,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    CONSTRAINT "ShopPricing_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ShopRate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "paperSize" TEXT NOT NULL,
    "isColor" BOOLEAN NOT NULL,
    "isDuplex" BOOLEAN NOT NULL,
    "perPageCents" INTEGER NOT NULL,
    "bulkPerPageCents" INTEGER,
    "additionalCopyPerPageCents" INTEGER,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    CONSTRAINT "ShopRate_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ShopPortalConfig" (
    "shopId" TEXT NOT NULL PRIMARY KEY,
    "collectCustomerName" BOOLEAN NOT NULL DEFAULT false,
    "customerNameRequired" BOOLEAN NOT NULL DEFAULT false,
    "collectCustomerPhone" BOOLEAN NOT NULL DEFAULT false,
    "customerPhoneRequired" BOOLEAN NOT NULL DEFAULT false,
    "enabledServices" JSONB NOT NULL DEFAULT '[]',
    "autoPrintMode" TEXT NOT NULL DEFAULT 'after-payment',
    "separatorMode" TEXT NOT NULL DEFAULT 'none',
    "separatorMinQueue" INTEGER NOT NULL DEFAULT 3,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    CONSTRAINT "ShopPortalConfig_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "Printer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "printerName" TEXT NOT NULL,
    "qrTargetUrl" TEXT NOT NULL,
    "qrCodeDataUrl" TEXT NOT NULL,
    "apiKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'online',
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    CONSTRAINT "Printer_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "PrinterTelemetry" (
    "printerId" TEXT NOT NULL PRIMARY KEY,
    "lastHeartbeat" DATETIME NOT NULL,
    "paperStatus" TEXT NOT NULL DEFAULT 'OK',
    "agentVersion" TEXT,
    "deviceId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    CONSTRAINT "PrinterTelemetry_printerId_fkey" FOREIGN KEY ("printerId") REFERENCES "Printer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "PrintJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "printerId" TEXT NOT NULL,
    "deviceId" TEXT,
    "tokenNumber" TEXT,
    "tokenDay" TEXT,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "fileName" TEXT NOT NULL,
    "s3Key" TEXT,
    "fileUrl" TEXT NOT NULL,
    "fileChecksum" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL DEFAULT 0,
    "pageCount" INTEGER NOT NULL,
    "copies" INTEGER NOT NULL,
    "isColor" BOOLEAN NOT NULL,
    "isDuplex" BOOLEAN NOT NULL DEFAULT false,
    "paperSize" TEXT NOT NULL DEFAULT 'A4',
    "pageRange" TEXT,
    "orientation" TEXT NOT NULL DEFAULT 'auto',
    "printConfig" JSONB,
    "totalPriceInCents" INTEGER NOT NULL,
    "priceSnapshot" JSONB,
    "paymentState" TEXT NOT NULL,
    "paymentProvider" TEXT,
    "paymentRef" TEXT,
    "razorpayOrderId" TEXT,
    "razorpayOrderAmountCents" INTEGER,
    "razorpayPaymentId" TEXT,
    "printState" TEXT NOT NULL,
    "idempotencyKey" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "lastAttemptAt" DATETIME,
    "errorMessage" TEXT,
    "failureCategory" TEXT,
    "queuedAt" DATETIME,
    "assignedAt" DATETIME,
    "printedAt" DATETIME,
    "completedAt" DATETIME,
    "documentDeletedAt" DATETIME,
    "declineReason" TEXT,
    "refundId" TEXT,
    "refundAmountCents" INTEGER,
    "refundedAt" DATETIME,
    "grossCents" INTEGER,
    "gatewayFeeCents" INTEGER,
    "gatewayTaxCents" INTEGER,
    "commissionBpsUsed" INTEGER,
    "routeFeeCents" INTEGER,
    "feesAreActual" BOOLEAN NOT NULL DEFAULT false,
    "payeeAccountId" TEXT,
    "transferId" TEXT,
    "transferStatus" TEXT,
    "transferSettlementStatus" TEXT,
    "transferOnHold" BOOLEAN,
    "transferReleasedAt" DATETIME,
    "transferReversalId" TEXT,
    "transferReversedAt" DATETIME,
    "transferFailureReason" TEXT,
    "settledAt" DATETIME,
    "transferAmountCents" INTEGER,
    "serviceFeeCents" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PrintJob_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PrintJob_printerId_fkey" FOREIGN KEY ("printerId") REFERENCES "Printer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "JobEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "fromState" TEXT,
    "toState" TEXT,
    "actor" TEXT,
    "detail" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    CONSTRAINT "JobEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "PrintJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "IdempotencyRecord" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "scope" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "responseBody" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "expiresAt" DATETIME NOT NULL
);

CREATE TABLE "AgentDevice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "printerId" TEXT NOT NULL,
    "deviceName" TEXT,
    "osVersion" TEXT,
    "agentVersion" TEXT,
    "tokenHash" TEXT NOT NULL,
    "tokenIssuedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "tokenExpiresAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'active',
    "revokedAt" DATETIME,
    "revokedReason" TEXT,
    "lastSeenAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    CONSTRAINT "AgentDevice_printerId_fkey" FOREIGN KEY ("printerId") REFERENCES "Printer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "AgentPairingCode" (
    "code" TEXT NOT NULL PRIMARY KEY,
    "printerId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "usedAt" DATETIME,
    "usedByDeviceId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))
);

CREATE TABLE "AgentSecurityEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "printerId" TEXT,
    "deviceId" TEXT,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'info',
    "detail" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))
);

CREATE TABLE "AdminUser" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT,
    "role" TEXT NOT NULL DEFAULT 'admin',
    "status" TEXT NOT NULL DEFAULT 'active',
    "lastLoginAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))
);

CREATE TABLE "AdminAuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actorId" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL DEFAULT 'shop',
    "targetId" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))
);

CREATE TABLE "ContactEnquiry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "shopName" TEXT,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "source" TEXT NOT NULL DEFAULT 'landing',
    "ipHash" TEXT,
    "userAgent" TEXT,
    "handledBy" TEXT,
    "handledAt" DATETIME,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))
);

CREATE TABLE "MerchantUser" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shopId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT,
    "phone" TEXT,
    "role" TEXT NOT NULL DEFAULT 'owner',
    "termsAcceptedAt" DATETIME,
    "termsVersion" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "lastLoginAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    CONSTRAINT "MerchantUser_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "WebhookEvent" (
    "eventId" TEXT NOT NULL PRIMARY KEY,
    "event" TEXT NOT NULL,
    "jobId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))
);

CREATE TABLE "PrinterDailyToken" (
    "printerId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "nextValue" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    "updatedAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')),
    PRIMARY KEY ("printerId", "day")
);

CREATE TABLE "PasswordResetToken" (
    "tokenHash" TEXT NOT NULL PRIMARY KEY,
    "merchantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "usedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))
);

CREATE TABLE "AgentRelease" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "version" TEXT NOT NULL,
    "downloadUrl" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'notify',
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "publishedBy" TEXT,
    "publishedByEmail" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now'))
);

CREATE INDEX "Shop_ownerEmail_idx" ON "Shop"("ownerEmail");
CREATE INDEX "Shop_archivedAt_idx" ON "Shop"("archivedAt");
CREATE INDEX "Shop_razorpayAccountId_idx" ON "Shop"("razorpayAccountId");
CREATE UNIQUE INDEX "ShopRate_shopId_paperSize_isColor_isDuplex_key" ON "ShopRate"("shopId", "paperSize", "isColor", "isDuplex");
CREATE INDEX "ShopRate_shopId_idx" ON "ShopRate"("shopId");
CREATE UNIQUE INDEX "Printer_apiKey_key" ON "Printer"("apiKey");
CREATE INDEX "Printer_shopId_idx" ON "Printer"("shopId");
CREATE INDEX "PrinterTelemetry_lastHeartbeat_idx" ON "PrinterTelemetry"("lastHeartbeat");
CREATE UNIQUE INDEX "PrintJob_orderId_key" ON "PrintJob"("orderId");
CREATE UNIQUE INDEX "PrintJob_razorpayPaymentId_key" ON "PrintJob"("razorpayPaymentId");
CREATE UNIQUE INDEX "PrintJob_idempotencyKey_key" ON "PrintJob"("idempotencyKey");
CREATE UNIQUE INDEX "PrintJob_transferId_key" ON "PrintJob"("transferId");
CREATE UNIQUE INDEX "PrintJob_transferReversalId_key" ON "PrintJob"("transferReversalId");
CREATE UNIQUE INDEX "PrintJob_printerId_tokenDay_tokenNumber_key" ON "PrintJob"("printerId", "tokenDay", "tokenNumber");
CREATE INDEX "PrintJob_printerId_printState_idx" ON "PrintJob"("printerId", "printState");
CREATE INDEX "PrintJob_shopId_createdAt_idx" ON "PrintJob"("shopId", "createdAt");
CREATE INDEX "PrintJob_printState_createdAt_idx" ON "PrintJob"("printState", "createdAt");
CREATE INDEX "PrintJob_paymentRef_idx" ON "PrintJob"("paymentRef");
CREATE INDEX "PrintJob_refundId_idx" ON "PrintJob"("refundId");
CREATE INDEX "JobEvent_jobId_createdAt_idx" ON "JobEvent"("jobId", "createdAt");
CREATE INDEX "JobEvent_type_createdAt_idx" ON "JobEvent"("type", "createdAt");
CREATE INDEX "IdempotencyRecord_scope_createdAt_idx" ON "IdempotencyRecord"("scope", "createdAt");
CREATE INDEX "IdempotencyRecord_expiresAt_idx" ON "IdempotencyRecord"("expiresAt");
CREATE UNIQUE INDEX "AgentDevice_tokenHash_key" ON "AgentDevice"("tokenHash");
CREATE INDEX "AgentDevice_printerId_status_idx" ON "AgentDevice"("printerId", "status");
CREATE INDEX "AgentDevice_lastSeenAt_idx" ON "AgentDevice"("lastSeenAt");
CREATE INDEX "AgentPairingCode_printerId_expiresAt_idx" ON "AgentPairingCode"("printerId", "expiresAt");
CREATE INDEX "AgentSecurityEvent_printerId_createdAt_idx" ON "AgentSecurityEvent"("printerId", "createdAt");
CREATE INDEX "AgentSecurityEvent_type_createdAt_idx" ON "AgentSecurityEvent"("type", "createdAt");
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");
CREATE INDEX "AdminUser_email_idx" ON "AdminUser"("email");
CREATE INDEX "AdminAuditLog_targetId_createdAt_idx" ON "AdminAuditLog"("targetId", "createdAt");
CREATE INDEX "AdminAuditLog_action_createdAt_idx" ON "AdminAuditLog"("action", "createdAt");
CREATE INDEX "AdminAuditLog_actorId_createdAt_idx" ON "AdminAuditLog"("actorId", "createdAt");
CREATE INDEX "ContactEnquiry_status_createdAt_idx" ON "ContactEnquiry"("status", "createdAt");
CREATE INDEX "ContactEnquiry_email_idx" ON "ContactEnquiry"("email");
CREATE UNIQUE INDEX "MerchantUser_email_key" ON "MerchantUser"("email");
CREATE INDEX "MerchantUser_shopId_idx" ON "MerchantUser"("shopId");
CREATE INDEX "MerchantUser_email_idx" ON "MerchantUser"("email");
CREATE INDEX "WebhookEvent_createdAt_idx" ON "WebhookEvent"("createdAt");
CREATE INDEX "PasswordResetToken_merchantId_idx" ON "PasswordResetToken"("merchantId");
CREATE INDEX "PasswordResetToken_expiresAt_idx" ON "PasswordResetToken"("expiresAt");
CREATE INDEX "AgentRelease_createdAt_idx" ON "AgentRelease"("createdAt");
