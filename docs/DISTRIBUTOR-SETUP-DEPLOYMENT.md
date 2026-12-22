# Distributor Setup: secure deployment notes

This feature adds a sequential numeric DB Code that is also the Distributor Login ID, DB Type, and an encrypted shared initial password.

## Required Edge Function secret

Before deploying `distribution-setup`, configure a strong server-side encryption secret:

```bash
openssl rand -base64 48
supabase secrets set DISTRIBUTOR_CONFIG_ENCRYPTION_KEY="<paste-generated-secret>"
```

Keep this value private. Do not commit it to GitHub, expose it in browser code, or put it in a SQL migration. The Edge Function derives an AES-GCM key from this secret. The shared initial password is encrypted before it is persisted; the plaintext is only held in Edge Function memory while provisioning an account.

## Deployment order

1. Validate migrations `0030_admin_distribution_setup.sql` and `0031_distributor_auto_code_common_password.sql` in a staging Supabase project.
2. Configure the Edge Function secret above.
3. Deploy the `distribution-setup` Edge Function.
4. Verify an authorized System Admin and Admin Department user can configure the starting code and common password.
5. Create a test Distributor and verify the generated numeric DB Code is also its Login ID and works through the existing employee login flow.
6. Verify the next account increments by one, duplicate DB IDs are rejected, and unauthorized users cannot configure or create accounts.

## Important behavior

- Starting DB Code accepts 6–30 digits. The first Distributor receives the exact configured value; subsequent accounts increment sequentially, preserving leading zeroes where possible.
- Changing the Starting DB Code resets the next number. Admins should choose a value that does not overlap existing employee IDs or Distributor codes.
- The same configured initial password is used for newly created Distributor accounts across sectors. Existing accounts are not changed when the common password is updated.
- The password is encrypted with AES-GCM before database storage. If the encryption secret is lost or rotated without re-encrypting the saved value, the saved common password cannot be decrypted; set a new common password in Distribution Setup after restoring the correct secret.
- No production migration or Edge Function deployment is performed by this PR.
