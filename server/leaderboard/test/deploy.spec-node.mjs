// node --test server/leaderboard/test/
// The hosting files in deploy/: the CloudFormation file declares exactly the stage 1 resources
// with their names, no secret value is in any file, the unit runs as a non-root user and
// restarts on failure, and the settings the set-up script writes are ones the server accepts.
// Reads files only. Nothing is applied, planned or sent anywhere. (cfn-lint is the full offline
// lint of the template; this spec needs no dependency and pins the resource list.)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../app.mjs';
import { DEFAULT_RATES, readConfig } from '../config.mjs';
import { mailerFromEnv } from '../mailer-env.mjs';
import { openSqliteStore } from '../store/sqlite.mjs';

const deployDir = fileURLToPath(new URL('../deploy/', import.meta.url));
const read = (name) => readFileSync(path.join(deployDir, name), 'utf8');
const template = read('fog-city.yaml');

/** The top-level section `name` of the template, as text. */
function section(name) {
  const start = template.search(new RegExp(`^${name}:$`, 'm'));
  assert.ok(start >= 0, 'no section ' + name);
  const rest = template.slice(start + name.length + 2);
  const end = rest.search(/^[A-Za-z]/m);
  return end < 0 ? rest : rest.slice(0, end);
}

/** { LogicalId: { type, condition, text } } for a section whose entries sit at two spaces. */
function entries(name) {
  const out = {};
  const text = section(name);
  const heads = [...text.matchAll(/^ {2}([A-Za-z0-9]+):$/gm)];
  heads.forEach((head, i) => {
    const body = text.slice(head.index, heads[i + 1]?.index ?? text.length);
    out[head[1]] = { type: /^ {4}Type: (.+)$/m.exec(body)?.[1] ?? null, condition: /^ {4}Condition: (.+)$/m.exec(body)?.[1] ?? null, text: body };
  });
  return out;
}

const resources = entries('Resources');
const parameters = entries('Parameters');
const has = (id, pattern) => assert.match(resources[id].text, pattern, id);

test('the file declares exactly the stage 1 resources', () => {
  const types = Object.fromEntries(Object.entries(resources).map(([id, r]) => [id, r.type]));
  assert.deepEqual(types, {
    Certificate: 'AWS::CertificateManager::Certificate',            // (4)
    GameBucket: 'AWS::S3::Bucket',                                  // (1)
    GameBucketPolicy: 'AWS::S3::BucketPolicy',                      //     the bucket is readable by the play distribution only
    SecurityHeadersPolicy: 'AWS::CloudFront::ResponseHeadersPolicy', // (3)
    GameCachePolicy: 'AWS::CloudFront::CachePolicy',                // (3)
    BoardTopCachePolicy: 'AWS::CloudFront::CachePolicy',            // (3)
    PlayOriginAccessControl: 'AWS::CloudFront::OriginAccessControl', // (2)
    PlayDistribution: 'AWS::CloudFront::Distribution',              // (2)
    Vpc: 'AWS::EC2::VPC',                                           // (6)
    PublicSubnet: 'AWS::EC2::Subnet',                               // (6)
    InternetGateway: 'AWS::EC2::InternetGateway',                   // (6)
    InternetGatewayAttachment: 'AWS::EC2::VPCGatewayAttachment',    //     the gateway on the VPC
    PublicRouteTable: 'AWS::EC2::RouteTable',                       // (6)
    PublicRoute: 'AWS::EC2::Route',                                 //     the route out
    PublicSubnetRouteTableAssociation: 'AWS::EC2::SubnetRouteTableAssociation', // the table on the subnet
    BoardSecurityGroup: 'AWS::EC2::SecurityGroup',                  // (7)
    BackupBucket: 'AWS::S3::Bucket',                                // (15)
    BoardLogGroup: 'AWS::Logs::LogGroup',                           // (16)
    BoardInstanceRole: 'AWS::IAM::Role',                            // (13)
    BoardInstanceProfile: 'AWS::IAM::InstanceProfile',              //      how an instance carries a role
    BoardDataVolume: 'AWS::EC2::Volume',                            // (9)
    BoardAddress: 'AWS::EC2::EIP',                                  // (10)
    BoardInstance: 'AWS::EC2::Instance',                            // (8)
    BoardAddressAssociation: 'AWS::EC2::EIPAssociation',            //      the address on the instance
    BoardDataVolumeAttachment: 'AWS::EC2::VolumeAttachment',        //      the disk on the instance
    BoardDistribution: 'AWS::CloudFront::Distribution',             // (11)
    DeployRole: 'AWS::IAM::Role',                                   // (14)
    BoardErrorLines: 'AWS::Logs::MetricFilter',                     //      what the errors alarm counts
    BoardErrorsAlarm: 'AWS::CloudWatch::Alarm',                     // (16)
    BoardDiskAlarm: 'AWS::CloudWatch::Alarm',                       // (16)
    BoardProcessAlarm: 'AWS::CloudWatch::Alarm',                    // (16)
    MonthlyBudget: 'AWS::Budgets::Budget',                          // (17)
  });
  // (5) no DNS resource, (12) no parameter resource, (18) no mail resource, and nothing unlisted.
  assert.doesNotMatch(template, /AWS::Route53|AWS::SSM::Parameter\b(?!::Value)|AWS::SES|AWS::SNS|AWS::Lambda|AWS::RDS|AWS::ElasticLoadBalancing|AWS::EC2::NatGateway|AWS::KMS/);
});

test('the certificate is the only us-east-1 resource and everything else is us-west-2', () => {
  for (const [id, resource] of Object.entries(resources))
    assert.equal(resource.condition, id === 'Certificate' ? 'InCertificateRegion' : 'InHomeRegion', id);
  const conditions = section('Conditions');
  assert.match(conditions, /InCertificateRegion: !Equals \[!Ref 'AWS::Region', us-east-1\]/);
  assert.match(conditions, /InHomeRegion: !And\n\s+- !Equals \[!Ref 'AWS::Region', us-west-2\]/);
  assert.match(section('Rules'), /!Contains \[\[us-west-2, us-east-1\], !Ref 'AWS::Region'\]/);
  has('Certificate', /DomainName: !Sub play\.\$\{DomainName\}/);
  has('Certificate', /- !Sub board\.\$\{DomainName\}/);
  has('Certificate', /ValidationMethod: DNS/);
  // Both distributions take the certificate by its us-east-1 ARN.
  assert.match(parameters.CertificateArn.text, /arn:aws:acm:us-east-1:/);
  for (const id of ['PlayDistribution', 'BoardDistribution']) has(id, /AcmCertificateArn: !Ref CertificateArn/);
});

test('the names are the ones given', () => {
  has('GameBucket', /BucketName: !Sub fog-city-game-\$\{AWS::AccountId\}/);
  has('BackupBucket', /BucketName: !Sub fog-city-board-backup-\$\{AWS::AccountId\}/);
  has('PlayDistribution', /Comment: fog-city-play\n/);
  has('PlayDistribution', /\{ Key: Name, Value: fog-city-play \}/);
  has('BoardDistribution', /Comment: fog-city-board\n/);
  has('PlayOriginAccessControl', /Name: fog-city-play\n/);
  has('SecurityHeadersPolicy', /Name: fog-city-security-headers\n/);
  has('GameCachePolicy', /Name: fog-city-game\n/);
  has('BoardTopCachePolicy', /Name: fog-city-board-top\n/);
  has('Vpc', /\{ Key: Name, Value: fog-city-vpc \}/);
  has('BoardSecurityGroup', /GroupName: fog-city-board-sg\n/);
  has('BoardInstance', /\{ Key: Name, Value: fog-city-board \}/);
  has('BoardInstanceRole', /RoleName: fog-city-board-instance\n/);
  has('DeployRole', /RoleName: fog-city-deploy\n/);
  has('BoardLogGroup', /LogGroupName: \/fog-city\/board\n/);
  has('MonthlyBudget', /BudgetName: fog-city-monthly\n/);
  // Every name in the file is a fog-city name, and every taggable resource carries the project tag.
  const named = [...template.matchAll(/^\s+(?:BucketName|GroupName|RoleName|InstanceProfileName|AlarmName|BudgetName|Name): (?:!Sub )?(\S+)$/gm)].map((m) => m[1]);
  assert.ok(named.length >= 14, String(named.length));
  for (const name of named) assert.match(name, /^fog-city-/, name);
  for (const [id, resource] of Object.entries(resources))
    if (/^ {6}Tags:$/m.test(resource.text)) assert.match(resource.text, /\{ Key: Project, Value: fog-city \}/, id);
});

test('(1) and (15): the buckets are private, the game bucket versioned, backups deleted after 30 days', () => {
  for (const id of ['GameBucket', 'BackupBucket']) {
    for (const setting of ['BlockPublicAcls', 'BlockPublicPolicy', 'IgnorePublicAcls', 'RestrictPublicBuckets']) has(id, new RegExp(setting + ': true'));
    has(id, /ObjectOwnership: BucketOwnerEnforced/);
    has(id, /SSEAlgorithm: AES256/);
    has(id, /DeletionPolicy: Retain/);
  }
  has('GameBucket', /VersioningConfiguration:\n\s+Status: Enabled/);
  has('BackupBucket', /ExpirationInDays: 30\n/);
  // (not versioned, so an expired backup is really gone)
  assert.doesNotMatch(resources.BackupBucket.text, /VersioningConfiguration/);
  // Only the play distribution reads the game bucket, through origin access control.
  has('GameBucketPolicy', /Service: cloudfront\.amazonaws\.com/);
  has('GameBucketPolicy', /AWS:SourceArn: !Sub arn:\$\{AWS::Partition\}:cloudfront::\$\{AWS::AccountId\}:distribution\/\$\{PlayDistribution\}/);
  has('PlayOriginAccessControl', /OriginAccessControlOriginType: s3\n\s+SigningBehavior: always\n\s+SigningProtocol: sigv4/);
  has('PlayDistribution', /OriginAccessControlId: !GetAtt PlayOriginAccessControl\.Id/);
  has('PlayDistribution', /CachePolicyId: !Ref GameCachePolicy/);
  has('PlayDistribution', /ResponseHeadersPolicyId: !Ref SecurityHeadersPolicy/);
});

test('(6) to (10): one small network, CloudFront-only access with no SSH, t4g.micro, an encrypted 8 GB gp3 disk, one address', () => {
  has('Vpc', /CidrBlock: 10\.60\.0\.0\/24\n/);
  has('PublicSubnet', /CidrBlock: 10\.60\.0\.0\/26\n/);
  has('PublicSubnet', /MapPublicIpOnLaunch: false/);

  // In: one rule, from the CloudFront origin prefix list, on the board port. Nothing else.
  const group = resources.BoardSecurityGroup.text;
  const ingress = group.slice(group.indexOf('SecurityGroupIngress:'), group.indexOf('SecurityGroupEgress:'));
  assert.equal([...ingress.matchAll(/IpProtocol:/g)].length, 1);
  assert.match(ingress, /FromPort: !Ref BoardPort\n\s+ToPort: !Ref BoardPort\n\s+SourcePrefixListId: !Ref CloudFrontOriginPrefixListId/);
  assert.doesNotMatch(ingress, /CidrIp|CidrIpv6|SourceSecurityGroup/);
  assert.match(parameters.CloudFrontOriginPrefixListId.text, /com\.amazonaws\.global\.cloudfront\.origin-facing/);
  // No SSH anywhere: no port 22, no key pair.
  assert.doesNotMatch(template, /(?:From|To)Port: 22\b|KeyName|KeyPair/);
  assert.match(String(parameters.BoardPort.text), /MinValue: 1024/);

  has('BoardInstance', /InstanceType: t4g\.micro\n/);
  has('BoardInstance', /HttpTokens: required\n/); // instance metadata version 2 only
  has('BoardInstance', /HttpPutResponseHopLimit: 1\n/);
  has('BoardInstance', /IamInstanceProfile: !Ref BoardInstanceProfile/);
  assert.match(parameters.BoardImageId.text, /al2023-ami-kernel-default-arm64/);
  has('BoardDataVolume', /Size: 8\n\s+VolumeType: gp3\n\s+Encrypted: true/);
  has('BoardDataVolume', /DeletionPolicy: Retain/);
  has('BoardDataVolumeAttachment', /VolumeId: !Ref BoardDataVolume/);
  has('BoardAddressAssociation', /InstanceId: !Ref BoardInstance/);
  assert.equal(Object.values(resources).filter((r) => r.type === 'AWS::EC2::EIP').length, 1);
});

test('(11): the board distribution caches nothing but the two top lists, for 2 seconds', () => {
  const board = resources.BoardDistribution.text;
  const byDefault = board.slice(board.indexOf('DefaultCacheBehavior:'), board.indexOf('CacheBehaviors:'));
  assert.match(byDefault, /CachePolicyId: 4135ea2d-6df8-44a3-9df3-4b5a84be39ad # AWS-managed: CachingDisabled/);
  assert.match(byDefault, /AllowedMethods: \[GET, HEAD, OPTIONS, PUT, PATCH, POST, DELETE\]/);
  assert.match(byDefault, /ViewerProtocolPolicy: https-only/);
  const cached = board.slice(board.indexOf('CacheBehaviors:'), board.indexOf('CustomErrorResponses:'));
  assert.deepEqual([...cached.matchAll(/PathPattern: (\S+)/g)].map((m) => m[1]), ['/courses/*/top', '/daily/*/top']);
  assert.equal([...cached.matchAll(/CachePolicyId: !Ref BoardTopCachePolicy/g)].length, 2);
  // Only GET (with HEAD and the preflight) reaches a cached path.
  assert.equal([...cached.matchAll(/AllowedMethods: \[GET, HEAD, OPTIONS\]\n\s+CachedMethods: \[GET, HEAD\]/g)].length, 2);
  has('BoardTopCachePolicy', /MinTTL: 2\n\s+DefaultTTL: 2\n\s+MaxTTL: 2\n/);
  has('BoardTopCachePolicy', /Headers: \[Origin\]/);
  // Errors are never kept.
  assert.equal([...board.matchAll(/ErrorCachingMinTTL: 0/g)].length, [...board.matchAll(/ErrorCode:/g)].length);
  has('BoardDistribution', /HTTPPort: !Ref BoardPort/);
});

test('(12): the two secrets are named and no value is in any file', () => {
  for (const name of ['/fog-city/board/LEADERBOARD_SECRET', '/fog-city/board/MAIL_KEY']) {
    has('BoardInstanceRole', new RegExp(`parameter${name}\\n`));
    assert.ok(read('start-board.sh').includes(`read_secret ${name})`), name);
  }
  // The role reads those two parameters and no other.
  const role = resources.BoardInstanceRole.text;
  const secrets = role.slice(role.indexOf('read-the-two-secrets'), role.indexOf('write-backups'));
  assert.equal([...secrets.matchAll(/:parameter\//g)].length, 2);
  assert.doesNotMatch(role, /AmazonSSMManagedInstanceCore|ManagedPolicyArns|ssm:\*|parameter\/\*/);

  // Nothing in deploy/ gives either setting a value, and nothing looks like a credential.
  for (const name of readdirSync(deployDir)) {
    const text = read(name);
    assert.doesNotMatch(text, /(?:LEADERBOARD_SECRET|MAIL_KEY) *[=:] *["']?[A-Za-z0-9+/_-]{8,}/, name);
    assert.doesNotMatch(text, /AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|\bre_[A-Za-z0-9]{16,}|-----BEGIN|aws_secret_access_key|password/i, name);
    assert.doesNotMatch(text, /^\s*set -[a-z]*x|^\s*set -o xtrace|bash -x/m, name); // (no command tracing: it would print the secrets)
  }
  // The server's own settings file holds no secret either.
  const settings = /<<SETTINGS\n([\s\S]*?)\nSETTINGS\n/.exec(read('setup-instance.sh'))[1];
  assert.doesNotMatch(settings, /SECRET|MAIL_KEY/);
});

test('(13) and (14): each role can do its job and no more', () => {
  const instance = resources.BoardInstanceRole.text;
  assert.deepEqual([...instance.matchAll(/PolicyName: (\S+)/g)].map((m) => m[1]), ['session-manager', 'read-the-two-secrets', 'write-backups', 'logs-and-metrics']);
  for (const action of ['ssm:UpdateInstanceInformation', 'ssmmessages:CreateControlChannel', 'ssmmessages:CreateDataChannel', 'ssmmessages:OpenControlChannel', 'ssmmessages:OpenDataChannel'])
    assert.ok(instance.includes('- ' + action + '\n'), action);
  // Backups: write only. The instance cannot read, list or delete what it uploaded.
  assert.match(instance, /- s3:PutObject\n\s+- s3:AbortMultipartUpload\n\s+Resource: !Sub \$\{BackupBucket\.Arn\}\/board\/\*/);
  assert.doesNotMatch(instance, /s3:Get|s3:List|s3:Delete|s3:\*/);

  const deploy = resources.DeployRole.text;
  assert.match(deploy, /Resource: !Sub \$\{GameBucket\.Arn\}\/releases\/\*/);
  assert.match(deploy, /cloudfront:UpdateDistribution/);
  assert.match(deploy, /cloudfront:CreateInvalidation/);
  assert.match(deploy, /Resource: !Sub arn:\$\{AWS::Partition\}:cloudfront::\$\{AWS::AccountId\}:distribution\/\$\{PlayDistribution\}/);
  assert.doesNotMatch(deploy, /s3:Delete|s3:\*|cloudfront:\*|(?:- |Action: )iam:|Resource: '\*'/);
  assert.match(parameters.GameOriginPath.text, /AllowedPattern: \^\/releases\//);
  has('PlayDistribution', /OriginPath: !Ref GameOriginPath/);
});

test('(16) and (17): 14 days of logs, three alarms, and a budget that mails at $25 and $100', () => {
  has('BoardLogGroup', /RetentionInDays: 14\n/);
  const alarms = Object.values(resources).filter((r) => r.type === 'AWS::CloudWatch::Alarm').map((r) => /AlarmName: (\S+)/.exec(r.text)[1]);
  assert.deepEqual(alarms, ['fog-city-board-errors', 'fog-city-board-disk-full', 'fog-city-board-process-down']);
  has('BoardProcessAlarm', /TreatMissingData: breaching/);
  has('MonthlyBudget', /TimeUnit: MONTHLY/);
  assert.deepEqual([...resources.MonthlyBudget.text.matchAll(/Threshold: (\d+)\n\s+ThresholdType: ABSOLUTE_VALUE/g)].map((m) => Number(m[1])), [25, 100]);
  assert.equal([...resources.MonthlyBudget.text.matchAll(/Address: !Ref AlertEmail/g)].length, 2);

  // The agent on the instance writes the log group and the metrics the alarms read.
  const agent = JSON.parse(read('cloudwatch-agent.json'));
  const [log] = agent.logs.logs_collected.files.collect_list;
  assert.equal(log.log_group_name, '/fog-city/board');
  assert.equal(log.file_path, '/var/log/fog-city/board.log');
  assert.ok(read('fog-city-board.service').includes('StandardOutput=append:' + log.file_path));
  assert.equal(agent.metrics.namespace, 'FogCity/Board');
  for (const id of ['BoardErrorLines', 'BoardErrorsAlarm', 'BoardDiskAlarm', 'BoardProcessAlarm']) has(id, /FogCity\/Board/);
  has('BoardInstanceRole', /cloudwatch:namespace: FogCity\/Board/);
  assert.deepEqual(agent.metrics.metrics_collected.disk.resources, ['/', '/var/lib/fog-city']);
  has('BoardDiskAlarm', /\{ Name: path, Value: \/var\/lib\/fog-city \}/);
  has('BoardDiskAlarm', /MetricName: disk_used_percent/);
  has('BoardProcessAlarm', /MetricName: procstat_lookup_pid_count/);
  // The process the alarm watches is the one the unit starts.
  const [watched] = agent.metrics.metrics_collected.procstat;
  assert.ok(read('start-board.sh').includes('/' + watched.pattern + '\n'), watched.pattern);
});

test('(18): the mail sender is a parameter, Resend or SES, and makes no resource', () => {
  assert.match(parameters.MailSender.text, /AllowedValues: \[resend, ses\]/);
  has('BoardInstance', /FOG_MAIL_SENDER='\$\{MailSender\}'/);
  has('BoardInstance', /FOG_MAIL_FROM='\$\{MailFrom\}'/);
  // A value that goes into the first-boot script inside single quotes cannot hold one.
  for (const name of ['DomainName', 'MailFrom', 'RepositoryUrl', 'RepositoryRef']) {
    const pattern = /AllowedPattern: (.+)$/m.exec(parameters[name].text)[1];
    for (const hostile of ["x'; reboot; '", 'a b"c', 'x$(id)', 'x`id`', 'x\ny'])
      assert.ok(!new RegExp(pattern).test(hostile), name + ' takes ' + JSON.stringify(hostile));
  }
});

test('the unit runs the board as a non-root user and restarts it on failure', () => {
  const unit = read('fog-city-board.service');
  const setting = (name) => [...unit.matchAll(new RegExp(`^${name}=(.*)$`, 'gm'))].map((m) => m[1]);
  assert.deepEqual(setting('User'), ['fogcity']);
  assert.deepEqual(setting('Group'), ['fogcity']);
  assert.deepEqual(setting('Restart'), ['on-failure']);
  assert.deepEqual(setting('NoNewPrivileges'), ['true']);
  assert.deepEqual(setting('ProtectSystem'), ['strict']);
  assert.deepEqual(setting('ReadWritePaths'), ['/var/lib/fog-city/board']);
  assert.deepEqual(setting('CapabilityBoundingSet'), ['']);
  assert.deepEqual(setting('EnvironmentFile'), ['/etc/fog-city/board.env']);
  assert.deepEqual(setting('WantedBy'), ['multi-user.target']);
  assert.match(setting('ExecStart')[0], /\/server\/leaderboard\/deploy\/start-board\.sh$/);
  assert.match(read('start-board.sh'), /^exec \/opt\/fog-city\/node\/bin\/node \/opt\/fog-city\/app\/server\/leaderboard\/main\.mjs$/m);
  // The backup runs as the same user; only the restart check runs as root.
  assert.match(read('fog-city-board-backup.service'), /^User=fogcity$/m);
  assert.doesNotMatch(unit + read('fog-city-board-backup.service'), /^User=root$/m);
  // The set-up script makes that user with no login and installs every unit it enables.
  const setup = read('setup-instance.sh');
  assert.match(setup, /useradd --system --no-create-home --home-dir \/nonexistent --shell \/sbin\/nologin fogcity/);
  for (const name of readdirSync(deployDir).filter((n) => /\.(service|timer)$/.test(n))) assert.ok(setup.includes(name), name);
});

test('the set-up script: Amazon Linux 2023 arm64, Node 22.18 or newer, updates on, no SSH', () => {
  const setup = read('setup-instance.sh');
  assert.match(setup, /\[ "\$\{ID:-\}" = amzn \] && \[ "\$\{VERSION_ID:-\}" = 2023 \]/);
  assert.match(setup, /\[ "\$\(uname -m\)" = aarch64 \]/);
  const [major, minor] = /^NODE_VERSION=(\d+)\.(\d+)\.\d+$/m.exec(setup).slice(1).map(Number);
  assert.ok(major > 22 || (major === 22 && minor >= 18), `Node ${major}.${minor}`);
  assert.match(setup, /^NODE_SHA256=[0-9a-f]{64}$/m);
  assert.match(setup, /sha256sum --check/);
  assert.match(setup, /linux-arm64\.tar\.xz/);
  assert.match(setup, /echo latest > \/etc\/dnf\/vars\/releasever/);
  assert.match(setup, /upgrade_type = security/);
  assert.match(setup, /apply_updates = yes/);
  assert.match(setup, /systemctl enable --now dnf-automatic\.timer/);
  assert.match(setup, /systemctl disable --now sshd\.service/);
  // A volume that already holds a file system is never formatted.
  assert.match(setup, /if \[ -z "\$kind" \]; then[\s\S]*?mkfs\.xfs/);
  assert.equal([...setup.matchAll(/mkfs/g)].length, 1);
  // The first-boot script in the template runs this file from the sparse checkout.
  has('BoardInstance', /git sparse-checkout set --no-cone '\/server\/leaderboard\/'/);
  has('BoardInstance', /bash \/opt\/fog-city\/app\/server\/leaderboard\/deploy\/setup-instance\.sh/);
});

test('the shell scripts parse', (t) => {
  if (spawnSync('bash', ['--version']).status !== 0) return t.skip('bash is not installed');
  for (const name of readdirSync(deployDir).filter((n) => n.endsWith('.sh'))) {
    const checked = spawnSync('bash', ['-n', path.join(deployDir, name)], { encoding: 'utf8' });
    assert.equal(checked.status, 0, name + ': ' + checked.stderr);
    assert.match(read(name), /^set -euo pipefail$/m, name);
  }
});

/** The settings file the set-up script writes, for a made-up domain. */
function instanceSettings() {
  const block = /<<SETTINGS\n([\s\S]*?)\nSETTINGS\n/.exec(read('setup-instance.sh'))[1];
  const given = { FOG_BOARD_PORT: '8788', FOG_DOMAIN: 'example.test', FOG_MAIL_SENDER: 'resend', FOG_MAIL_FROM: 'Fog City <updates@mail.example.test>',
    FOG_REGION: 'us-west-2', FOG_BACKUP_BUCKET: 'fog-city-board-backup-000000000000', DATA: '/var/lib/fog-city' };
  return Object.fromEntries(block.split('\n').map((line) => {
    const [, name, value] = /^([A-Z_]+)=(.*)$/.exec(line);
    return [name, value.replace(/^"(.*)"$/, '$1').replace(/\$([A-Z_]+)/g, (_, v) => { assert.ok(v in given, v); return given[v]; })];
  }));
}

test('the instance settings are the ones asked for, and the server starts with them', () => {
  const settings = instanceSettings();
  assert.deepEqual(settings, {
    NODE_ENV: 'production',
    HOST: '0.0.0.0',
    PORT: '8788',
    LEADERBOARD_DB: '/var/lib/fog-city/board/leaderboard.sqlite', // on the EBS volume (mounted at /var/lib/fog-city)
    LEADERBOARD_PUBLIC_URL: 'https://board.example.test',
    ALLOWED_ORIGINS: 'https://play.example.test',
    CLIENT_IP_HEADER: 'x-forwarded-for',
    MAIL_SENDER: 'resend',
    MAIL_FROM: 'Fog City <updates@mail.example.test>',
    MAIL_REGION: 'us-west-2',
    AWS_REGION: 'us-west-2',
    BACKUP_BUCKET: 'fog-city-board-backup-000000000000',
  });
  assert.match(read('setup-instance.sh'), /^DATA=\/var\/lib\/fog-city$/m);

  // With the two secrets added (made-up values), the server's own config reading accepts them.
  const env = { ...settings, LEADERBOARD_SECRET: 'made-up-for-this-test-'.padEnd(40, 'x'), MAIL_KEY: 'made-up-resend-key-for-tests-0123456789' };
  const config = readConfig(env);
  assert.equal(config.host, '0.0.0.0');
  assert.equal(config.port, 8788);
  assert.equal(config.dbFile, '/var/lib/fog-city/board/leaderboard.sqlite');
  assert.equal(config.publicUrl, 'https://board.example.test');
  assert.deepEqual(config.origins, ['https://play.example.test']);
  assert.equal(config.clientIpHeader, 'x-forwarded-for');
  assert.equal(mailerFromEnv(env, { fetch: async () => { throw Error('no request in this test'); } }).label, 'mail goes out through Resend');
  // Without the secrets, production refuses to start (so a missing parameter cannot go unnoticed).
  assert.throws(() => readConfig(settings), /LEADERBOARD_SECRET must be set/);
  assert.throws(() => mailerFromEnv(settings), /MAIL_KEY must be set/);
});

test('behind CloudFront the client address is the last X-Forwarded-For entry, which a visitor cannot forge', async (t) => {
  // CloudFront adds the address it saw after anything the visitor sent. With CLIENT_IP_HEADER
  // set as on the instance, the per-address limits follow that entry and ignore the rest.
  const config = { secret: 'test-secret-'.padEnd(40, 'x'), origins: ['https://play.example.test'], publicUrl: 'https://board.example.test',
    clientIpHeader: instanceSettings().CLIENT_IP_HEADER, rates: { ...structuredClone(DEFAULT_RATES), create: { limit: 1, windowMs: 60 * 60_000 } },
    runMaxAgeMs: 30 * 60_000, clockSlackMs: 3_000 };
  const store = openSqliteStore(':memory:');
  const server = http.createServer(createApp({ store, mailer: { async send() {} }, config }).handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await store.close(); });
  const newPlayer = async (forwarded) => (await fetch(`http://127.0.0.1:${server.address().port}/players`, { method: 'POST', headers: { 'x-forwarded-for': forwarded } })).status;

  assert.equal(await newPlayer('198.51.100.1, 203.0.113.9'), 201);
  // The same visitor, pretending to be someone else: still the same address to the board.
  assert.equal(await newPlayer('198.51.100.2, 203.0.113.9'), 429);
  assert.equal(await newPlayer('203.0.113.9'), 429);
  // Another visitor is not held back by the first one.
  assert.equal(await newPlayer('203.0.113.9, 203.0.113.77'), 201);
});
