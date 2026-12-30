import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBridges, bridgeArgs } from '../engine/extension/experiments/ponts.sys.mjs';
const FP = 'A'.repeat(40);
const OBFS = `obfs4 192.0.2.1:443 ${FP} cert=ab+/c iat-mode=0`;
// Même forme que le pt_config.json de la Tor Expert Bundle 16.0.4.
const config = {
  pluggableTransports: {
    lyrebird: 'ClientTransportPlugin meek_lite,obfs2,obfs3,obfs4,scramblesuit,webtunnel exec ${pt_path}lyrebird.exe',
    snowflake: 'ClientTransportPlugin snowflake exec ${pt_path}lyrebird.exe',
  },
  bridges: { obfs4: [OBFS, OBFS.replace('.1:', '.2:')], snowflake: [`snowflake 192.0.2.3:80 ${FP} url=https://a.example/ fronts=b.example,c.example ice=stun:d.example:3478 utls-imitate=x`] },
};

test('Ponts collés : préfixe, espaces et formats du Tor Project', () => {
  assert.deepEqual(parseBridges(`\r\n  Bridge ${OBFS}  \r\n192.0.2.9:9001 ${FP}\n`), [OBFS, `192.0.2.9:9001 ${FP}`]);
  assert.equal(parseBridges(`webtunnel [2001:db8::1]:443 ${FP} url=https://a.example/x?y=1 ver=0.0.1`).length, 1);
});

test('Options et commandes injectées refusées', () => {
  for (const bad of ['', 'bonjour', 'obfs4', '--ControlPort 9051', `${OBFS} --ControlPort`, `${OBFS} "x y"`, `${OBFS} cert=$(calc)`, 'a.example:443',
    `autre 192.0.2.1:443 ${FP}`, '192.0.2.1:443 cert=x', 'ClientTransportPlugin obfs4 exec calc.exe', OBFS + '\n%include C:\\x', OBFS + '\u0000', OBFS + '\u2028x'])
    assert.throws(() => parseBridges(bad), undefined, bad);
  assert.throws(() => parseBridges(`${OBFS}\nfaux`), /Ligne 2/);
  assert.throws(() => parseBridges(Array(21).fill(OBFS).join('\n')), /20/);
});

test('Options de tor.exe selon le choix', () => {
  assert.deepEqual(bridgeArgs('direct', 'faux', null), []);
  const args = bridgeArgs('obfs4', '', config);
  assert.deepEqual(args.slice(0, 4), ['--UseBridges', '1', '--ClientTransportPlugin', 'meek_lite,obfs2,obfs3,obfs4,scramblesuit,webtunnel exec lyrebird.exe']);
  assert.equal(args.filter((a) => a === '--Bridge').length, 2);
  assert.equal(bridgeArgs('snowflake', '', config)[3], 'snowflake exec lyrebird.exe');
  assert.deepEqual(bridgeArgs('custom', `192.0.2.9:9001 ${FP}`, config), ['--UseBridges', '1', '--Bridge', `192.0.2.9:9001 ${FP}`]);
  assert.throws(() => bridgeArgs('obfs4', '', { bridges: config.bridges }));
  assert.throws(() => bridgeArgs('obfs4', '', { ...config, pluggableTransports: { lyrebird: 'ClientTransportPlugin obfs4 exec calc.exe' } }));
});
