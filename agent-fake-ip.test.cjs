'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isIP } = require('node:net');
const { connectionOptions } = require('./upstream-guard.cjs');

const fake = ['198.18.0.110', '2001:2::63'];
async function resolve(addresses, allowAgentFakeIp = true, origin = 'https://relay.example') {
  const url = new URL(origin);
  const options = connectionOptions(url, {
    allowAgentFakeIp,
    allowLoopback: false,
    privateUpstreams: '',
    lookup: (_host, _options, cb) =>
      cb(null, addresses.map((address) => ({ address, family: isIP(address) }))),
  });
  return new Promise((resolve, reject) =>
    options.lookup(url.hostname, { all: true }, (err, result) =>
      err ? reject(err) : resolve(result.map((entry) => entry.address)),
    ),
  );
}

test('已核验 HTTPS 域名兼容 Clash 双栈 DNS，保留原始地址顺序', async () => {
  for (const records of [fake, [fake[0]], [fake[1]], ['1.1.1.1', ...fake]])
    assert.deepEqual(await resolve(records), records);
  await assert.rejects(resolve(fake, false), /Fake-IP/);
  await assert.rejects(resolve(fake, true, 'http://relay.example'), /Fake-IP/);
  for (const origin of ['https://198.18.0.110', 'https://[2001:2::63]'])
    await assert.rejects(resolve(fake, true, origin), /Fake-IP/);
});

test('Fake-IP 不放行混入的本机、内网、链路本地或其他保留地址', async () => {
  for (const ip of ['127.0.0.1', '192.168.0.1', '169.254.169.254', '::1', 'fc00::1', '198.19.0.1'])
    await assert.rejects(resolve([...fake, ip]), /受限网络/);
});
